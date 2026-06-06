## 1. Hide `file_list.xlsx` from "Add or Remove Files"

**Where it shows up**
`src/utils/rawFiles.ts → listPreviousRawEntries` scans the result ZIP for `raw_transactions_overall_*.xlsx` / `raw_transactions_*.xlsx`. The backend has produced a `raw_transactions_*_file_list.xlsx` (or similar) whose base name strips to `file_list.xlsx`, so it gets surfaced as a "pre-existing" user file with the "Already Processed" badge in `CaseUpload.tsx`.

**Fix**
In `listPreviousRawEntries`, skip any entry whose base name equals an internal/system filename. Concretely, skip when `parsed.base.toLowerCase() === "file_list.xlsx"`. Keep the list extensible (small constant `SYSTEM_FILES = new Set(["file_list.xlsx"])`) so we can add others later without touching call sites.

This is a one-line behavioral filter — no UI changes, no DB changes. Affects:
- `CaseUpload.tsx` Add/Remove Files screen (no longer shows it)
- `CaseDetail.tsx` merged-file fallback (already only reads via `listPreviousRawEntries`)

## 2. RCA: "View Results (Coming Soon)" for the original owner after an admin re-run

**What's happening**
- Original case was created by `sp-south.br_demo@up.gov.in`.
- Admin (`anmol@gmail.com`) re-ran it. The new result is saved via `handle_result_upload`, which inserts a row into `public.result_files` with `user_id = <admin user id>` (the user who triggered the upload), and `cases.result_zip_url` is set to `NULL` (new secure flow).
- `useResultFileStatus` (client hook) does a direct `select` from `public.result_files` filtered by `case_id` + `is_current` + `file_type='result_zip'`.
- The RLS policy on `public.result_files` only matches the row's `user_id = auth.uid()` (no case‑owner branch — unlike `result_artifacts`, which already has `EXISTS(... cases.creator_id = auth.uid())`).
- Result: the original owner gets zero rows back ⇒ `hasResults = false` ⇒ the button renders "View Results (Coming Soon)" and stays disabled. Not a bug in `result_zip_url` logic; it's an RLS visibility gap on `result_files`.

The download path (`get-result-file` edge function) already authorizes by case ownership + admin, so once visibility is fixed, the original owner can also open the results.

**Fix — single migration**
Add the same two SELECT policies that `result_artifacts` has, on `public.result_files`:

```sql
-- Allow the case owner to see result_files rows for their case
CREATE POLICY "Case owners can view their result files"
  ON public.result_files
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.cases c
      WHERE c.id = result_files.case_id
        AND c.creator_id = auth.uid()
    )
  );

-- Admins can see all result files
CREATE POLICY "Admins can view all result files"
  ON public.result_files
  FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));
```

Existing policies are left in place (writes remain service‑role only; the row‑owner select policy, if any, is unaffected). PostgREST returns the union of matching policies, so admins and the case owner now both see the row, while unrelated users still cannot.

No frontend changes are needed for issue 2 — once the hook's query returns the row, `hasResults` becomes `true`, the "Coming Soon" copy disappears, and the existing `get-result-file` edge function serves the signed URL.

## Files touched

- `src/utils/rawFiles.ts` — filter out `file_list.xlsx`.
- New migration in `supabase/migrations/` — add the two SELECT policies on `public.result_files`.

No changes to `useResultFileStatus`, `CaseDetail.tsx`, `CaseUpload.tsx`, edge functions, or the timeline/archive code.
