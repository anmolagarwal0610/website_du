/**
 * Artifact-based JSZip-compatible adapter (Phase 2–4).
 *
 * When the backend uploads per-artifact files (instead of one giant ZIP),
 * the `get-result-artifacts` Edge Function returns a list of
 * `{ kind, path, size, signedUrl }`. This adapter exposes that list
 * through the small subset of the JSZip API used by `loadAnalysisFiles`
 * and the lazy viewers — `.files` (map of entries) and `.file(name)`
 * returning `{ async("text" | "arraybuffer" | "blob" | "uint8array") }`.
 *
 * Entries are keyed by their path *relative to the result run folder*
 * (so callers can keep using `zipData.file("poi_summary.json")`,
 * `zipData.file("poi_flows_per_file_sankeys/foo.html")`, etc.).
 *
 * Each entry is fetched on demand and cached in a small LRU so re-opens
 * are instant without holding the whole result in RAM.
 */
import { supabase } from "@/integrations/supabase/client";

type AsyncType = "text" | "arraybuffer" | "blob" | "uint8array" | "string";

interface RemoteArtifact {
  kind: string;
  path: string;
  size: number | null;
  signedUrl: string | null;
}

interface ArtifactEntry {
  name: string;          // relative key used by loadAnalysisFiles
  fullPath: string;      // storage path
  signedUrl: string;
  dir: false;
  async: (type: AsyncType) => Promise<unknown>;
}

export interface ArtifactZipLike {
  files: Record<string, ArtifactEntry>;
  file: (name: string) => ArtifactEntry | null;
  __isArtifactZip: true;
}

const MAX_CACHE_BYTES = 64 * 1024 * 1024; // 64 MB
const cache = new Map<string, { buf: ArrayBuffer; size: number }>();
let cacheBytes = 0;

function lruGet(key: string): ArrayBuffer | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  cache.delete(key);
  cache.set(key, hit);
  return hit.buf;
}

function lruSet(key: string, buf: ArrayBuffer) {
  const size = buf.byteLength;
  if (size > MAX_CACHE_BYTES) return;
  if (cache.has(key)) {
    const old = cache.get(key)!;
    cacheBytes -= old.size;
    cache.delete(key);
  }
  cache.set(key, { buf, size });
  cacheBytes += size;
  while (cacheBytes > MAX_CACHE_BYTES && cache.size > 0) {
    const oldestKey = cache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    const oldest = cache.get(oldestKey)!;
    cacheBytes -= oldest.size;
    cache.delete(oldestKey);
  }
}

function commonPrefixDir(paths: string[]): string {
  if (paths.length === 0) return "";
  // Compute longest common prefix that ends at a "/"
  let prefix = paths[0];
  for (let i = 1; i < paths.length; i++) {
    const p = paths[i];
    let j = 0;
    while (j < prefix.length && j < p.length && prefix[j] === p[j]) j++;
    prefix = prefix.slice(0, j);
    if (!prefix) break;
  }
  const lastSlash = prefix.lastIndexOf("/");
  return lastSlash >= 0 ? prefix.slice(0, lastSlash + 1) : "";
}

async function fetchArtifact(signedUrl: string, fullPath: string): Promise<ArrayBuffer> {
  const cached = lruGet(fullPath);
  if (cached) return cached;
  const res = await fetch(signedUrl);
  if (!res.ok) throw new Error(`Failed to fetch artifact ${fullPath}: ${res.status}`);
  const buf = await res.arrayBuffer();
  lruSet(fullPath, buf);
  return buf;
}

function buildEntry(name: string, fullPath: string, signedUrl: string): ArtifactEntry {
  return {
    name,
    fullPath,
    signedUrl,
    dir: false,
    async: async (type: AsyncType) => {
      const buf = await fetchArtifact(signedUrl, fullPath);
      switch (type) {
        case "arraybuffer":
          return buf;
        case "uint8array":
          return new Uint8Array(buf);
        case "blob":
          return new Blob([buf]);
        case "text":
        case "string":
        default:
          return new TextDecoder("utf-8").decode(buf);
      }
    },
  };
}

/**
 * Try to open the case's result as per-artifact storage objects via the
 * `get-result-artifacts` Edge Function. Returns a JSZip-compatible
 * facade, or `null` if no manifest/artifacts exist for the case (caller
 * should then fall back to the legacy streaming-ZIP path).
 */
export async function tryOpenArtifactZip(caseId: string): Promise<ArtifactZipLike | null> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return null;

    const response = await supabase.functions.invoke("get-result-artifacts", {
      body: { caseId },
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (response.error) {
      console.warn("[artifactZip] get-result-artifacts error:", response.error);
      return null;
    }
    const data = response.data as { artifacts?: RemoteArtifact[]; notFound?: boolean };
    if (data?.notFound || !data?.artifacts || data.artifacts.length === 0) {
      return null;
    }
    const artifacts = data.artifacts.filter((a) => !!a.signedUrl);
    if (artifacts.length === 0) return null;

    const prefix = commonPrefixDir(artifacts.map((a) => a.path));
    const files: Record<string, ArtifactEntry> = {};
    for (const a of artifacts) {
      const rel = a.path.startsWith(prefix) ? a.path.slice(prefix.length) : a.path;
      files[rel] = buildEntry(rel, a.path, a.signedUrl!);
    }

    return {
      files,
      file(name: string) {
        if (files[name]) return files[name];
        // Fallback: tolerate callers that pass a slightly different key
        // (e.g. nested "subdir/file" vs basename).
        const lower = name.toLowerCase();
        const exact = Object.keys(files).find((k) => k.toLowerCase() === lower);
        if (exact) return files[exact];
        const suffix = Object.keys(files).find((k) => k.toLowerCase().endsWith("/" + lower));
        return suffix ? files[suffix] : null;
      },
      __isArtifactZip: true,
    };
  } catch (e) {
    console.warn("[artifactZip] failed to open artifact zip:", e);
    return null;
  }
}