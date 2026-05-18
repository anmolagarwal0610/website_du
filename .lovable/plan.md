## RCA

### How PDFs survive but Excels don't

`CaseUpload.loadPreExistingFiles` only reconstructs **Excel** entries from the prior result ZIP (`raw_transactions_overall_*.xlsx` / `raw_transactions_*.xlsx`). PDFs are **never** added back into the `files` state in Add-Files mode, so PDFs never enter the upload pipeline and their original storage objects in `case-files/<user>/<case>/<pdf>` stay untouched forever. That's why PDFs always preview/download fine.

Excels, by contrast, ARE put back into `files` (with `isPreExisting: true`) so they ship in the ZIP to the backend. Before our recent fix, every entry in `files` was also re-uploaded to `case-files/<user>/<case>/<name>` with `upsert: true`, overwriting the user's original Excel object with the backend-parsed `raw_transactions_overall_*.xlsx` blob. The DB `case_files` row kept the original name and URL, so the eye/download buttons silently served the parsed file.

### Why it still appears broken after the fix

The current `uploadInput.ts` already skips per-file storage upload for `preExisting[i] === true`, and `CaseUpload.tsx` does pass `preExistingFlags` end-to-end (verified at lines 596–607, 802–837). So new Add-Files runs from this point forward should NOT overwrite the original.

However, **the fix only stops future overwrites — it cannot restore originals that were already replaced by earlier Add-Files runs** (the prior content lives only in the user's local upload history, not in our storage). The case the user is currently inspecting (`e8f73bc6-…`) very likely has its Excel objects already replaced from prior runs done before the fix was deployed. That's the most probable reason the issue "still appears".

A second, smaller concern: in `CaseUpload.tsx` line 596 we build `uploadFiles` by wrapping `f.file` in a new `File` with the sanitized name. For pre-existing entries, `f.file` is the parsed `raw_transactions_overall_*.xlsx` blob, not the original — which is correct for the ZIP we ship to the backend. The skip-upload guard in `uploadInput.ts` is therefore the only thing preventing storage overwrite. We should confirm the index alignment is intact (it is: `files.map` → `uploadFiles`, and the same `files.map` → `preExistingFlags`, so indices line up).

## Validation

1. Pick a **fresh case** that has never been put through Add-Files. Note the size of the original `<user>/<case>/<excel>.xlsx` storage object.
2. Open Add-Files, add nothing, hit Run.
3. After the job finishes, check the same storage object's size + content. With the fix it must be byte-identical to step 1. Without the fix it would be replaced by the much smaller parsed raw_transactions Excel.
4. Hit the eye + download on that file from CaseDetail — it should be the user's original.

For the **currently broken case** (`e8f73bc6-…`): the originals are already gone in storage from pre-fix runs. We cannot recover them automatically. Options for the user:
- Accept the loss for that case and rely on the fix going forward.
- Re-upload the originals manually (we can add a small admin restore flow if needed — out of scope for this plan).

## Changes proposed

No code changes. The two existing changes (`uploadInput.ts` skip-upload + `CaseUpload.tsx` `preExistingFlags`) are correct and sufficient for all new runs.

I'd like to confirm two things before doing anything else:

1. Is the case you're testing on the same `e8f73bc6-…` one used in the prior RCA, or a fresh case created after the fix shipped?
2. Do you want me to add an admin/maintenance flow to re-upload originals for cases damaged by pre-fix runs? (Separate task — not in this plan.)
