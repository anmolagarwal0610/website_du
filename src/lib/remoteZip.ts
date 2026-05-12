/**
 * RemoteZip — JSZip-compatible read-only adapter backed by `@zip.js/zip.js`
 * with HTTP Range requests, so we never need to download the entire result
 * ZIP into browser memory.
 *
 * Why: For large analysis results, downloading + holding a 100+ MB ZIP in
 * memory and then decoding everything eagerly with JSZip freezes weak
 * machines. zip.js can read only the central directory (a few KB at the
 * end of the file) and then fetch individual entries on demand via Range
 * GETs. Memory stays bounded by what the user actually views.
 *
 * The adapter exposes the small JSZip subset our app actually consumes:
 *   - `zip.files` : Record<string, { dir: boolean }>
 *   - `zip.file(name)` : entry | null
 *   - entry.async("text" | "arraybuffer" | "blob" | "base64") : Promise<…>
 *
 * That subset is structurally compatible with JSZip, so we cast to JSZip at
 * the boundary and every downstream consumer (ExcelViewer, SummaryTableViewer,
 * BeneficiaryTransactionsDialog, traceTransaction, etc.) keeps working
 * untouched.
 *
 * On failure (e.g. a CDN that doesn't honor Range), call `openRemoteZip` with
 * `fallbackBuffer` to fall back to a fully-downloaded JSZip — preserves
 * 100% backward compatibility with older / smaller results.
 */
import {
  HttpRangeReader,
  HttpReader,
  ZipReader,
  BlobWriter,
  TextWriter,
  Uint8ArrayWriter,
  configure,
} from "@zip.js/zip.js";

// `Entry` from zip.js is a discriminated union (FileEntry | DirectoryEntry)
// that hides `getData` behind the file branch. We use a permissive shape
// because we always check `entry.directory` before reading bytes.
type AnyEntry = {
  filename: string;
  directory: boolean;
  getData?: (writer: unknown) => Promise<unknown>;
};
import JSZip from "jszip";

// Disable web workers inside zip.js — Lovable's Vite setup does not bundle
// the worker chunks reliably, and the work we do (decompress one entry at a
// time, on demand) is small enough that the main thread is fine.
configure({ useWebWorkers: false });

type AsyncType = "text" | "arraybuffer" | "blob" | "base64" | "uint8array";

interface ZipEntryAdapter {
  name: string;
  dir: boolean;
  async(type: AsyncType): Promise<unknown>;
}

const MAX_CACHE_BYTES = 64 * 1024 * 1024; // 64 MB rolling cache of decoded entries

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(
      null,
      bytes.subarray(i, i + chunk) as unknown as number[],
    );
  }
  return btoa(binary);
}

/**
 * Streaming, range-read ZIP. Implements the JSZip subset used by the app.
 */
class RemoteZip {
  public files: Record<string, ZipEntryAdapter> = {};
  private reader: ZipReader<unknown>;
  private entriesByName = new Map<string, AnyEntry>();
  private cache = new Map<string, { bytes: Uint8Array }>();
  private cacheBytes = 0;

  private constructor(reader: ZipReader<unknown>, entries: AnyEntry[]) {
    this.reader = reader;
    for (const entry of entries) {
      this.entriesByName.set(entry.filename, entry);
      this.files[entry.filename] = this.makeAdapter(entry);
    }
  }

  static async fromUrl(url: string): Promise<RemoteZip> {
    // Try a true range-reader first (single round-trip for the central directory),
    // and if the server reports it can't seek, fall back to a streaming reader.
    let reader: ZipReader<unknown>;
    try {
      reader = new ZipReader(new HttpRangeReader(url));
      const entries = (await reader.getEntries()) as unknown as AnyEntry[];
      return new RemoteZip(reader, entries);
    } catch (rangeErr) {
      console.warn("[RemoteZip] Range read failed, falling back to HttpReader:", rangeErr);
      reader = new ZipReader(new HttpReader(url));
      const entries = (await reader.getEntries()) as unknown as AnyEntry[];
      return new RemoteZip(reader, entries);
    }
  }

  private makeAdapter(entry: AnyEntry): ZipEntryAdapter {
    return {
      name: entry.filename,
      dir: entry.directory,
      async: async (type: AsyncType) => {
        const bytes = await this.getBytes(entry);
        switch (type) {
          case "uint8array":
            return bytes;
          case "arraybuffer":
            // Return a fresh ArrayBuffer copy so consumers can transfer/detach safely.
            return bytes.slice().buffer;
          case "blob":
            return new Blob([bytes.slice().buffer]);
          case "base64":
            return uint8ToBase64(bytes);
          case "text":
          default:
            return new TextDecoder("utf-8").decode(bytes);
        }
      },
    };
  }

  private async getBytes(entry: AnyEntry): Promise<Uint8Array> {
    const cached = this.cache.get(entry.filename);
    if (cached) return cached.bytes;

    if (!entry.getData) {
      throw new Error(`ZIP entry has no data accessor: ${entry.filename}`);
    }
    const writer = new Uint8ArrayWriter();
    const bytes = (await entry.getData(writer)) as Uint8Array;

    // LRU-ish cache: drop oldest entries until we fit under the budget.
    this.cache.set(entry.filename, { bytes });
    this.cacheBytes += bytes.byteLength;
    while (this.cacheBytes > MAX_CACHE_BYTES) {
      const firstKey = this.cache.keys().next().value as string | undefined;
      if (!firstKey || firstKey === entry.filename) break;
      const evicted = this.cache.get(firstKey);
      if (evicted) this.cacheBytes -= evicted.bytes.byteLength;
      this.cache.delete(firstKey);
    }
    return bytes;
  }

  /** JSZip parity. */
  file(name: string): ZipEntryAdapter | null {
    return this.files[name] ?? null;
  }

  /** Best-effort cleanup. */
  async close(): Promise<void> {
    try {
      await this.reader.close();
    } catch {
      // ignore — closing the underlying HTTP reader is not critical
    }
    this.cache.clear();
    this.cacheBytes = 0;
  }
}

/**
 * Open a ZIP for reading. Strategy:
 *  1. Try streaming via HTTP Range requests against `signedUrl`.
 *  2. If that throws (CORS, no Range, malformed central directory), and a
 *     `fallbackBuffer` is supplied, transparently fall back to a fully
 *     in-memory JSZip — guaranteeing backward compatibility with older
 *     result objects.
 *
 * Returned object is typed as `JSZip` because the adapter implements the
 * subset the app actually uses; the cast keeps existing call sites
 * (`ExcelViewer`, `SummaryTableViewer`, etc.) untouched.
 */
export async function openRemoteZip(
  signedUrl: string,
  fallbackBuffer?: ArrayBuffer | null,
): Promise<JSZip> {
  try {
    const remote = await RemoteZip.fromUrl(signedUrl);
    return remote as unknown as JSZip;
  } catch (err) {
    console.warn("[openRemoteZip] streaming failed, falling back to in-memory JSZip:", err);
    let buffer = fallbackBuffer ?? null;
    if (!buffer) {
      const res = await fetch(signedUrl);
      if (!res.ok) throw new Error(`Failed to fetch ZIP (${res.status})`);
      buffer = await res.arrayBuffer();
    }
    const jszip = new JSZip();
    return await jszip.loadAsync(buffer);
  }
}

// Re-export so non-zip consumers don't have to import JSZip directly.
export type { JSZip };
// Avoid "unused import" warnings for writer types we may want later.
export { BlobWriter, TextWriter, Uint8ArrayWriter };
