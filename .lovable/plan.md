## Problem

Today the analysis "Results" page loads everything by:

1. Calling `get-result-file` Edge Function → signed URL for `result-files/<…>.zip`.
2. Downloading the entire ZIP into browser memory (`fetchFileForParsing` → `ArrayBuffer`).
3. `JSZip.loadAsync(arrayBuffer)` — keeps the full ZIP in RAM.
4. Eagerly extracting and parsing **everything** in `loadAnalysisFiles()` (CaseAnalysisResults.tsx ~lines 678–1150):
  - `beneficiaries_by_file.xlsx` (parsed twice: ExcelJS + SheetJS with cell styles)
  - `poi_summary.json`, `owner_mismatch_alerts.json`, `timeline_config.json`, `report_data.json`, `fund_traces.json`
  - All `poi_flows*.html`, `fund_trail_main.html`, every `poi_flows_per_file_sankeys/*.html`, every `name_*.html`+`name_*.png`
  - Creates blob URLs for every PNG/HTML/JSON that may be displayed.
5. Lazy parts (per-file raw/summary/POI Excel) are still served from the same in-memory `JSZip`.

For a "big" result (hundreds of POI HTMLs, large raw Excel files, embedded sankeys), this creates **3 memory copies** (compressed ZIP arraybuffer, JSZip internal store, decompressed strings/blobs), runs heavy synchronous Excel parsing on the main thread, and freezes weak machines before the page even renders.

---

## Industry-grade options

### Option A — Object-level storage (split the ZIP, fetch artifacts on demand) ★ Recommended

Stop shipping a monolithic ZIP. The worker uploads each artifact as its own object in `result-files/<user>/<case>/<run>/…` and writes a `manifest.json`:

```text
result-files/<user>/<case>/<run>/
  manifest.json
  poi_summary.json
  owner_mismatch_alerts.json
  timeline_config.json
  report_data.json
  beneficiaries_by_file.xlsx
  beneficiaries_by_file.preview.json
  poi_flows_main.html
  poi_flows_sankey.html
  fund_trail_main.html
  raw_transactions_<base>.xlsx
  summary_<base>.xlsx
  poi/POI_<name>.xlsx
  graphs/name_<name>.html
  graphs/name_<name>.png
  sankeys/sankey_<base>.html
```

A new table `result_artifacts(result_file_id, kind, path, size_bytes, sha256)` indexes them. `get-result-file` (or a new `get-result-artifact`) returns either a single signed URL or a batch of signed URLs from `manifest.json`.

Frontend changes:

- On open, fetch only the small "shell" set: `manifest.json`, `poi_summary.json`, `report_data.json`, `owner_mismatch_alerts.json`, `timeline_config.json`, `beneficiaries_by_file.preview.json` (+ first page of `beneficiaries_by_file.xlsx`).
- Lazy-load every other artifact when its tab/row is opened (raw/summary Excel, POI Excel, sankey HTML, POI HTML, PNG).
- Keep a small LRU cache so re-opens are instant; never hold the whole result in RAM.
- Excel parsing moves into a Web Worker (already used elsewhere via `workers/headerDetection.worker.ts`).

Pros: largest UX win, low/constant memory, instant first paint, downloads scale with what the user actually views, works well for slow networks (HTTP/2 parallelism + range requests), CDN-friendly. Survives client OOMs because nothing is ever fully in RAM.
Cons: backend worker must change to upload N files + manifest (one-time effort); existing ZIP-based "Download Report" needs a separate ZIP or a server-side zipper (see Option C addendum).

### Option B — Keep one ZIP, stream + range-read it in the browser

Use the ZIP "central directory" trick: a ZIP's index lives at the **end** of the file. With Supabase signed URLs we can issue HTTP `Range` requests and read only the entries we need.

Libraries: `[@zip.js/zip.js](https://gildas-lormeau.github.io/zip.js/)` supports `HttpRangeReader` / `HttpReader` — it fetches the central directory first, then individual entries on demand. Already production-grade.

Frontend changes:

- Replace `JSZip.loadAsync(arrayBuffer)` with `new zip.ZipReader(new zip.HttpRangeReader(signedUrl))`.
- Keep current `loadAnalysisFiles` shape but extract entries lazily by name; never download the whole archive.
- Move Excel parse into a Worker.

Pros: **no backend change**. Big reduction in memory + time-to-first-paint. Works against existing `result_zip_*.zip` objects.
Cons: Supabase storage must serve `Range` correctly (it does for the underlying S3 object, and signed URLs pass through), but every read incurs a round-trip — slow networks may feel chatty. Still need to download large entries in full when viewed (e.g., a 50 MB raw Excel). ZIP must not be solid/encrypted (ours isn't).

### Option C — Server-side rendering (precompute small JSON views)

Have the backend, at the moment it produces the result, also write **small page-ready JSON snapshots** for each tab/section (e.g. `summary_view.json`, `beneficiaries_page_1.json`, `poi_index.json`) and only fetch HTML/Excel when the user explicitly clicks "Open file". The browser never parses Excel for the headline experience.

Pros: by far the lightest browser; weakest machines suddenly work; pages render in < 1 s.
Cons: largest backend change; requires schema for each view; still need raw files for advanced drill-downs (so usually combined with Option A).

### Addendum — keep "Download full ZIP" working

Option A breaks the existing "download ZIP" button. Two clean ways to keep it:

1. Backend **also** uploads `bundle.zip` (one extra object) — simplest, costs 2× storage on the bundle.
2. Add a `download-result-bundle` Edge Function that streams a freshly built ZIP from the per-artifact objects on the fly (Deno `streams` + `zip.js`/`fflate`), no extra storage.

---

## Recommendation

Adopt **Option A** as the long-term architecture (matches how Notion, Figma exports, BigQuery exports etc. work) and implement **Option B in parallel as a fallback** for cases produced before the migration. New cases go through A; legacy ZIPs are served via B so historical results keep working without re-running.

---

## Migration plan

### Phase 0 — instrumentation (1 day, no behavior change)

- Add timings + `performance.memory` snapshots around `fetchFileForParsing`, `JSZip.loadAsync`, and `loadAnalysisFiles` so we have a baseline (P50/P95 by ZIP size).
- Capture `result_files.file_size_bytes` distribution so we know the real "big" threshold.

### Phase 1 — Option B drop-in (1–2 days, frontend-only, ships fast)

- Replace `JSZip` usage in `CaseAnalysisResults.tsx` (and `LazySummaryTableViewer`, `ExcelViewer`) with `@zip.js/zip.js` + `HttpRangeReader` against the existing signed URL.
- Move the `parseExcelFile` calls into a dedicated Web Worker (`src/workers/excelParser.worker.ts`).
- Add an LRU around blob URLs so we revoke them when memory pressure hits.
- Behind a feature flag (`results.streamingZip`) to roll out gradually.

After Phase 1, big-ZIP cases stop hanging the browser even without backend changes.

### Phase 2 — Backend: write per-artifact objects + `manifest.json` (1 week)

- Worker change: instead of (or in addition to) uploading `result_zip_*.zip`, upload each artifact under `result-files/<user>/<case>/<run>/…` and a `manifest.json` listing `{kind, path, size, sha256}`.
- New table `result_artifacts` (`id`, `result_file_id`, `kind`, `path`, `size_bytes`, `sha256`, `created_at`) with RLS mirroring `result_files`. `kind` enum: `manifest | summary_xlsx | raw_xlsx | poi_xlsx | sankey_html | poi_html | poi_png | main_html | json_metadata | bundle_zip`.
- Extend `handle_result_upload` RPC to accept an optional `p_artifacts jsonb[]` and bulk-insert into `result_artifacts` in the same transaction.
- Keep writing `bundle.zip` (for "Download full ZIP") OR add `download-result-bundle` Edge Function (decide at Phase 2 review).

### Phase 3 — New Edge Function `get-result-artifacts` (2–3 days)

- Auth identical to `get-result-file`.
- Input: `caseId`, `kinds?: string[]`, `paths?: string[]`.
- Output: `[{path, kind, signedUrl, size}]`. Defaults to the "shell" set if no filter.
- Add a 1-hour cache header so repeated opens reuse URLs.

### Phase 4 — Frontend: switch to artifact-based loader (1 week)

- New hook `useResultArtifacts(caseId)` returns the manifest + a `getSignedUrl(path)` helper.
- Rewrite `loadAnalysisFiles` as `loadShellArtifacts` (loads only manifest + headline JSON + first Excel page).
- All "open this file" actions (per-file summary, raw, POI, sankey, name graph) call `getSignedUrl(path)` then stream-parse via the Worker.
- Keep the Phase-1 streaming-ZIP path as the **legacy fallback** (when the case has no `manifest.json`).

### Phase 5 — Rollout & cleanup (ongoing)

- Reprocess (optional) high-value historical cases to backfill artifacts; everything else stays on the legacy streaming-ZIP fallback forever.
- After 95% of opens hit Phase 4, retire the JSZip code path.
- Update retention/cleanup cron to walk `result_artifacts` instead of single objects.

---

## Technical details for the engineer

- Library: `@zip.js/zip.js` (MIT, 30k+ stars, used in production tools like Squoosh) — `import { ZipReader, HttpRangeReader } from "@zip.js/zip.js"`.
- Excel worker: SheetJS works fine inside a Web Worker; transfer `ArrayBuffer` via `postMessage` with `[buffer]` transfer-list to avoid copies.
- Memory: hold at most the **current tab's** parsed object; explicitly call `URL.revokeObjectURL` and drop references when the user navigates away.
- Range support: Supabase's storage proxy honors `Range` for signed URLs; verify in Phase 1 with `curl -H 'Range: bytes=0-1023'`.
- Manifest schema (Phase 2):
  ```json
  {
    "version": 1,
    "case_id": "...",
    "run_id": "...",
    "created_at": "...",
    "artifacts": [
      {"kind": "summary_xlsx", "path": "summary_<base>.xlsx", "size": 123456, "sha256": "..."},
      {"kind": "sankey_html", "path": "sankeys/sankey_<base>.html", "size": 98765, "sha256": "..."}
    ]
  }
  ```
- RLS: `result_artifacts` policies = "user owns parent case OR has admin role" (mirror `result_files`). No public access. Storage objects stay in the existing private `result-files` bucket.
- Backwards compatibility: `result_zip_url`, `result_files`, `useResultFileStatus` continue to work; `useResultArtifacts` is additive.

---

## What the user gets

- **Phase 1 alone** (frontend-only): big ZIPs stop hanging the browser, time-to-first-render drops 5–10× on weak machines, no backend work.
- **After Phase 4**: opening a case with hundreds of POIs feels like opening a normal web page — first paint in < 1 s regardless of total result size, memory usage bounded by the current view, and old computers stop crashing.  
  
Implememt the Plan and ensure backward compatibility so that any old case remains accesible