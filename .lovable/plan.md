## 1. Real-time archive/unarchive in "View All Cases"

`CaseListView.tsx` currently calls `window.location.reload()` after toggling status, which is what triggers the slow full-page refresh. `Cases.tsx` already subscribes to Realtime UPDATE events on `cases` and patches local state in-place — so the reload is redundant.

- Remove the `window.location.reload()` in both Archive and Unarchive `DropdownMenuItem` handlers in `src/components/app/CaseListView.tsx`.
- The Realtime channel in `Cases.tsx` will update the row automatically (status badge changes immediately). Keep the toast.

## 2. CaseDetail header + Files-card button layout

In `src/pages/app/CaseDetail.tsx`:

- The header section already wraps Archive + Delete in a single `flex items-center gap-1` group — that part is correct. (Visual issue is only on the Files card.)
- The Files card `CardTitle` has `justify-between` with **three** sibling children, which pushes the middle group (Download All + Add/Remove) into the center. Restructure so there are only two siblings:
  - Left: `FileText` + label.
  - Right: a single flex group containing — in order — Download All, Add or Remove Files, Continue Analysis, Add Files. Move the two `Draft`-status buttons (`Continue Analysis`, `Add Files`) **inside** the same right-side `<div className="flex flex-wrap items-center gap-2">` that already holds Download All and Add/Remove. This restores the original layout where Download All sits next to Continue Analysis.

## 3. Restore previous status when unarchiving

Today `restoreCaseStatus` infers the target from `result_zip_url`/`hitl_stage`/`csv_zip_url` and defaults to `Draft` when none are set, which is why some cases come back as Draft.

- Add a new column `cases.pre_archive_status` (text, nullable) via migration.
- In `updateCaseStatus`: when the new status is `Archived` and the current status is not already `Archived`, also write `pre_archive_status = <current status>` in the same UPDATE. Implement this by fetching the current row first (or doing it inside a single SQL update via a CTE) — keep it in the API layer.
- In `restoreCaseStatus`: read `pre_archive_status`; if present, restore to that exact value and clear the column. Fall back to the existing inference only if `pre_archive_status` is null (covers cases archived before this change).

## 4. RCA + fix for vanishing files in Add/Remove flow ("manish" case)

### Root cause

`CaseUpload.tsx` (Add Files mode) builds the "pre-existing files" list **from the result ZIP's `raw_transactions_*.xlsx` entries** via `listPreviousRawEntries(zipData)` (line 420). It then treats `case_files` DB rows whose base name is missing from that list as "removed by the user" and deletes them from DB + storage (lines 789–811).

Failure mode: if a prior analysis didn't emit a `raw_transactions_*.xlsx` for every uploaded statement (e.g. backend skipped one, a merged sub-file wasn't echoed, or a parse failed silently), those originals are NOT in `rawEntries` → on the next Add/Remove cycle they are silently deleted from `case_files` and Storage. Over repeated cycles the entire original-PDF set is wiped, even though the user only intended to add/remove a couple of files.

Sub-files inside a merge group are an additional risk: they live in `case_files` but never appear individually as `raw_transactions_*` entries (only the primary does), so they would always be flagged for deletion. (If they're currently surviving it's only because the deletion is keyed on `originalDbFiles` which includes sub-file names but the diff still drops them.)

### Fix

In `src/pages/app/CaseUpload.tsx`, decouple "what to delete" from "what to show as pre-existing":

1. Keep the visual pre-existing list seeded from `listPreviousRawEntries(zipData)` (so the Add-Files UI still shows the parsed Excel previews).
2. Track a separate `keepBaseNames` set built from the union of:
   - base names currently kept in the UI (`files.filter(f => f.isPreExisting)`),
   - every sub-file name in the persisted `merge_config.json` whose primary is kept,
   - every original `case_files` base name that the user did **not** explicitly remove (i.e. don't auto-classify a DB file as "removed" just because no raw_transactions entry exists for it).
3. Change the Step A diff (lines 789–811) to only delete DB files when their base name was explicitly removed via the UI's remove action — i.e. compare against the **original** pre-existing list captured at load time (`originalPreExistingFiles`) rather than the entire `originalDbFiles` list. Files in `originalDbFiles` that were never surfaced in the UI must be left untouched.
4. Add a guard: if the computed `dbFilesToDelete` length is `>= originalDbFiles.length` (i.e. we'd wipe everything), abort the run and toast an error rather than silently destroying user data.
5. Add an `analysis_submitted` event payload field `removed_files: dbFilesToDelete` for forensic trail in the timeline.

### Verification

- After the fix, the "manish" case is unrecoverable for already-deleted files (storage objects + rows are gone). Note this in the user-facing reply; mention checking the Storage bucket for any orphaned objects under `{user_id}/{case_id}/` that the trigger may not have cleaned up.
- Add a console.log of `originalDbFiles` vs `dbFilesToDelete` before the delete loop so future cycles are auditable.

## Technical notes

- Migration: single `ALTER TABLE public.cases ADD COLUMN pre_archive_status text;` — no RLS changes needed, existing case policies cover it.
- No edge-function changes.
- No type-file edits (regenerated automatically after migration).
