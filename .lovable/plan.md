## Status check

Good news — most of the rerun path **already benefits from the artifact flow** without code changes, because `analysisData.zipData` on the Results page is now the JSZip-shaped `artifactZip` adapter (lazy fetch per file). What still needs fixing are the two places that **download the full ZIP via `fetchFileForParsing`** before opening it with JSZip, plus the storage-cleanup cron.

```text
Place                               | Today                                  | Action
------------------------------------+----------------------------------------+----------------------------
1) Apply Changes (Results page)     | uses analysisData.zipData (artifactZip)| ✅ already lazy — verify only
2) Add/Remove Files → CaseUpload    | fetchFileForParsing + JSZip.loadAsync  | 🔧 use tryOpenArtifactZip
3) CaseDetail owner_mismatch loader | fetchFileForParsing + JSZip.loadAsync  | 🔧 use tryOpenArtifactZip
4) Storage cleanup cron at midnight | cleans result_files only               | 🔧 also clean result_artifacts + run_* folders
```

No backend / RPC / DB schema changes needed — the worker, RPC, `result_artifacts` table, and cron job already exist.

---

## 1) Verify Apply Changes (Results page) — no code change

`handleApplyChanges` (CaseAnalysisResults.tsx) iterates `analysisData.zipData` and calls `.file(name).async("arraybuffer")` only on the entries it actually copies into `reanalysis.zip` (the `raw_transactions_*.xlsx` files + `merge_config.json` + `timeline_config.json`).

- When the case has artifacts, `analysisData.zipData` is the `artifactZip` adapter, which **fetches each file from storage on demand**. So a rerun that previously needed all raw Excel + JSON now downloads only those files (≈ N × raw Excel size, no HTML/PNG/POI Excel).
- Legacy cases (no artifacts) keep using the streaming-ZIP / full-ZIP fallback.

**Action:** add one console.log line + manual test on a real case to confirm only the expected files are fetched. No code change required beyond logging.

---

## 2) `src/pages/app/CaseUpload.tsx` — `loadPreExistingFiles`

Currently (≈ lines 360–410) it does:

```ts
const arrayBuffer = await fetchFileForParsing(caseId, legacyUrl || null, 'result_zip');
const zip = new JSZip();
const zipData = await zip.loadAsync(arrayBuffer);
```

Replace with the same 3-tier strategy used on the Results page:

```ts
import { tryOpenArtifactZip } from "@/lib/artifactZip";
import { openRemoteZip } from "@/lib/remoteZip";

let zipData: JSZip | null = null;

// Tier 1 — per-artifact (fastest, fetches only raw_transactions_* + merge_config + owner_mismatch_alerts)
zipData = (await tryOpenArtifactZip(caseId)) as unknown as JSZip | null;

// Tier 2 — streaming ZIP (range-read, no full download)
if (!zipData) {
  try {
    const secure = await getSecureFileUrl(caseId, "result_zip");
    const signedUrl = secure?.signedUrl ?? legacyUrl ?? null;
    if (signedUrl) zipData = await openRemoteZip(signedUrl);
  } catch (e) {
    console.warn("[AddFiles] streaming open failed:", e);
  }
}

// Tier 3 — legacy full download (preserved for very old cases)
if (!zipData) {
  const arrayBuffer = await fetchFileForParsing(caseId, legacyUrl || null, "result_zip");
  if (!arrayBuffer) throw new Error("Failed to fetch result ZIP");
  zipData = await new JSZip().loadAsync(arrayBuffer);
}
```

The rest of the function (`listPreviousRawEntries`, `merge_config.json`, `owner_mismatch_alerts.json`) is **unchanged** — it already uses the JSZip subset that all three adapters expose.

Net effect: in Add/Remove Files, instead of a 100 MB ZIP download, the browser fetches only the few raw Excels (~5–20 MB total) and 2 small JSONs.

---

## 3) `src/pages/app/CaseDetail.tsx` — owner mismatch loader (≈ lines 67–84)

Currently it always fetches the full ZIP just to read one ~10 KB JSON. Same 3-tier swap:

```ts
import { tryOpenArtifactZip } from "@/lib/artifactZip";
import { openRemoteZip } from "@/lib/remoteZip";

useEffect(() => {
  if (!id || !hasResults) return;
  let cancelled = false;
  (async () => {
    try {
      let zip: JSZip | null = (await tryOpenArtifactZip(id)) as unknown as JSZip | null;

      if (!zip) {
        try {
          const secure = await getSecureFileUrl(id, "result_zip");
          const signedUrl = secure?.signedUrl ?? case_?.result_zip_url ?? null;
          if (signedUrl) zip = await openRemoteZip(signedUrl);
        } catch { /* fall through */ }
      }

      if (!zip) {
        const buf = await fetchFileForParsing(id, case_?.result_zip_url, "result_zip");
        if (!buf || cancelled) return;
        zip = await new JSZip().loadAsync(buf);
      }

      const alerts = await loadOwnerMismatchAlerts(zip);
      if (!cancelled) setOwnerAlerts(alerts);
    } catch (e) {
      console.warn("[CaseDetail] Failed to load owner mismatch alerts:", e);
    }
  })();
  return () => { cancelled = true; };
}, [id, hasResults, case_?.result_zip_url, case_?.updated_at, fetchFileForParsing]);
```

(`getSecureFileUrl` already comes from `useSecureDownload` — add it to the existing destructure on line 47.)

For an artifact case this drops the page from "fetch 100 MB" to "fetch 1 file × ~10 KB".

---

## 4) Storage cleanup at midnight — extend the existing cron

There is already a cron `nightly-storage-cleanup` (`0 0 * * *`) calling `cleanup-storage`. Today it cleans the `result_files` table + `result-files/<user>/<case>/<file>.zip` objects, but it doesn't know about the new `result_artifacts` table or the `run_<ts>/...` subfolders.

Two small additions to `supabase/functions/cleanup-storage/index.ts`:

### 4a. Cascade-delete `result_artifacts` when `result_files` rows are deleted

In **Step 4** ("Retain only 2 latest result files per case") and **Step 5** ("orphaned result_files"), before deleting the `result_files` rows:

```ts
// Delete artifact storage objects for these result_files
const { data: arts } = await supabase
  .from('result_artifacts')
  .select('path')
  .in('result_file_id', idsToDelete);

if (arts && arts.length > 0) {
  const artPaths = arts.map(a => a.path);
  for (let i = 0; i < artPaths.length; i += 100) {
    await supabase.storage.from('result-files').remove(artPaths.slice(i, i + 100));
  }
  // result_artifacts rows themselves
  await supabase.from('result_artifacts').delete().in('result_file_id', idsToDelete);
  result.artifactsDeleted = (result.artifactsDeleted || 0) + arts.length;
}
```

### 4b. Sweep orphan `run_<ts>/` folders inside each case folder (Step 6 already walks them)

Replace the inner loop's "list files" with a recursive list so it picks up `run_<ts>/` and `run_<ts>/poi_flows_per_file_sankeys/` objects, and delete any `run_<ts>/` whose corresponding `result_file_id` is no longer in `result_files`. Concretely, for each `<user>/<case>/run_<ts>` prefix:

```ts
const { data: rfRows } = await supabase
  .from('result_files')
  .select('storage_path')
  .eq('case_id', caseFolder.name);
const livePrefixes = new Set(
  (rfRows ?? []).map(r => r.storage_path.replace(/\/bundle\.zip$/, ''))
);

const { data: runFolders } = await supabase.storage
  .from('result-files')
  .list(`${userFolder.name}/${caseFolder.name}`, { limit: 500 });

for (const rf of runFolders ?? []) {
  if (!rf.name.startsWith('run_')) continue;
  const fullPrefix = `${userFolder.name}/${caseFolder.name}/${rf.name}`;
  if (livePrefixes.has(fullPrefix)) continue;          // still referenced — keep
  // delete the entire run_* tree
  await deleteFolderRecursive('result-files', fullPrefix, supabase);
}
```

Add a small helper:

```ts
async function deleteFolderRecursive(bucket: string, prefix: string, supabase: any) {
  const stack = [prefix];
  const allPaths: string[] = [];
  while (stack.length) {
    const cur = stack.pop()!;
    const { data: entries } = await supabase.storage.from(bucket).list(cur, { limit: 1000 });
    for (const e of entries ?? []) {
      const p = `${cur}/${e.name}`;
      if (e.id === null) stack.push(p);  // sub-folder
      else allPaths.push(p);
    }
  }
  for (let i = 0; i < allPaths.length; i += 100) {
    await supabase.storage.from(bucket).remove(allPaths.slice(i, i + 100));
  }
}
```

### 4c. Update `delete_case_storage_files` trigger (already deletes `result_files`)

The existing trigger removes `case-files`/`result-files` objects matching `'%/' || OLD.id::text || '/%'`, which **already covers the new `<user>/<case>/run_<ts>/...` paths** (the `case_id` segment matches). Add **one extra DELETE** so artifact rows are removed at the same instant the case is deleted (currently they'd be cleaned only at midnight):

```sql
DELETE FROM public.result_artifacts WHERE case_id = OLD.id;
```

This is a 1-line schema migration and is safe (CASCADE-equivalent behavior).

No cron schedule change is needed — it already runs at midnight.

---

## Summary of files touched

| File | Change |
|------|--------|
| `src/pages/app/CaseUpload.tsx` | 3-tier loader in `loadPreExistingFiles` |
| `src/pages/app/CaseDetail.tsx` | 3-tier loader in owner-mismatch effect |
| `src/pages/app/CaseAnalysisResults.tsx` | one console.log to confirm artifact reuse on Apply Changes |
| `supabase/functions/cleanup-storage/index.ts` | cascade-delete `result_artifacts`, sweep orphan `run_*/` folders |
| New migration | add `DELETE FROM result_artifacts WHERE case_id = OLD.id;` to `delete_case_storage_files()` trigger |

## Backward compatibility

- Every code path keeps the legacy fallback (`fetchFileForParsing` + `JSZip.loadAsync`).
- Cleanup additions only delete what's already orphaned; they never touch `is_current = true` rows or live `run_<ts>/` prefixes.
- No frontend contract changes — `analysisData.zipData`, `listPreviousRawEntries`, `loadOwnerMismatchAlerts` continue to work unchanged.

## How to verify

1. Open an artifact-enabled case, click **Add Files** — DevTools Network should show only `raw_transactions_*.xlsx` + `merge_config.json` + `owner_mismatch_alerts.json` GETs to `result-files/...`, not a `bundle.zip` GET.
2. From the Results page, merge two names and click **Apply Changes** — same network pattern; the `reanalysis.zip` POST still goes to the backend.
3. Delete a case → confirm `result_artifacts` rows for that case_id are gone immediately (SQL: `select count(*) from result_artifacts where case_id = '…';`).
4. Manually invoke `cleanup-storage` once after the changes; confirm orphan `run_<ts>/` folders are removed and `result_artifacts` row count drops accordingly.