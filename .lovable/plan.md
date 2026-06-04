## Goal

Roll back the recent unarchive-position/notification changes (which are causing the "Failed to unarchive the case" error) while keeping the timeline graph tabs feature intact.

## Changes

### 1. `src/api/cases.ts`
- Restore `updateCaseStatus` to its original simple form: just `update({ status }).eq('id', caseId)`. Remove the `pre_archive_status` / `pre_archive_updated_at` snapshot logic.
- Replace `restoreCaseStatus` (RPC call) with the original client-side logic that infers a target status (`Ready` if `result_zip_url` exists, else `Review` if `hitl_stage`/`csv_zip_url`, else `Draft`) and calls `updateCaseStatus`.

### 2. `src/components/app/CaseListView.tsx`
- No structural change needed — it already calls `restoreCaseStatus(caseId)`, which will now use the reverted implementation. Keep as-is.

### 3. Database migration (new)
- Drop the `restore_case_status(uuid)` RPC (no longer used).
- Drop the `pre_archive_updated_at` column from `cases`. Leave `pre_archive_status` alone if other code/migrations reference it; verify and drop only if unused.
- Restore `update_cases_updated_at()` trigger to the version that does not special-case unarchive (the snippet shown in `<db-functions>` is already the pre-fix version — no change needed there).

### 4. Files untouched (timeline feature stays)
- `src/components/app/FileSankeyModal.tsx` — tabbed Sankey/Timeline UI kept.
- `src/pages/app/CaseAnalysisResults.tsx` — timeline extraction from `poi_flows_per_file_timelines/` kept.
- `src/integrations/supabase/types.ts` — regenerated automatically after migration.

## Accepted regression

After revert, unarchiving a case will once again:
- Move it to the top of recent activity (updated_at = now()).
- Re-fire the "Ready" notification if its restored status is Ready.

This is the original behavior — restoring it eliminates the unarchive error. We can revisit a safer fix later if desired.

## Verification

- Archive a case → disappears from recent activity, appears on top of All Cases. ✓
- Unarchive a case → no error toast, case returns to its prior status (Ready/Review/Draft). ✓
- Open a case results page → Sankey + Timeline tabs both work in the file graph modal. ✓
