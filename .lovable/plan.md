## 1) Archive / Unarchive flow

### Current state

- `updateCaseStatus(caseId, 'Archived')` exists in `src/api/cases.ts` and is wired only from the `CaseListView` dropdown.
- `'Archived'` is already in `CaseStatus`. The dropdown always shows "Archive" even when the case is already archived.
- No UI on the case preview page (`CaseDetail.tsx`) to archive.

### Changes

**a. New helper `restoreCaseStatus(caseId)` in `src/api/cases.ts**`

- Reads the case row; picks the restore target:
  - `Ready` if `result_zip_url` is set OR a secure result file exists,
  - else `Review` if `hitl_stage` is set / CSVs exist,
  - else `Draft`.
- Calls `updateCaseStatus(caseId, target)`.
- Keeps logic in one place so list view + detail view share it.

**b. `CaseListView.tsx` dropdown**

- Replace single "Archive" item with a conditional item:
  - If `caseItem.status === 'Archived'` → "Unarchive" (calls `restoreCaseStatus`).
  - Else → "Archive" (existing path).
- Update toast strings (`cases.caseUnarchived`, `cases.caseUnarchivedDesc`, `cases.unarchive`, `cases.unarchiveError`) and add them to `en.json` and `hi.json`.
- Keep the page reload after action (matches existing pattern).

**c. `CaseDetail.tsx` header — new subtle Archive/Unarchive icon button**

- Insert directly to the left of the existing Trash icon (same `variant="ghost" size="icon" opacity-60 hover:opacity-100` styling so it reads as subtle).
- Icon: `Archive` from `lucide-react` when not archived; `ArchiveRestore` when archived.
- Tooltip: "Archive Case" / "Unarchive Case".
- Wraps in the same `TooltipProvider/Tooltip` block so spacing matches.
- On click → call `updateCaseStatus(id, 'Archived')` or `restoreCaseStatus(id)`, show a toast, then `setCase(prev => ({ ...prev, status: newStatus }))` so the badge updates without a hard reload.
- No layout/UI shifts elsewhere.

### Why no DB migration

- We rely on the existing `cases.status` field — no schema change is needed. `restoreCaseStatus` infers the target from columns that already exist.

---

## 2) Share Fund Trail — RCA + fix

### Symptoms

- Clicking the Share button on the Transaction Flow Analysis section, copying the link, opening in a new tab → diagram renders empty.
- Used to work earlier.

### Root cause analysis

`src/components/app/ShareFundTrailDialog.tsx` uploads whatever the page passes in `fundTrailHtml`. The page (`CaseAnalysisResults.tsx` line 806) sets:

```ts
parsedData.fundTrailHtml = await zipData.file("fund_trail_main.html").async("text");
```

This is the **raw template HTML straight from the result ZIP**, not the current rendered iframe state. Two things broke it:

1. **The backend's `fund_trail_main.html` no longer ships with the data inlined.** The interactive viewer in the app (`FundTrailViewer.tsx`) hydrates the iframe via `postMessage` using cached data from the parent (see memory note `features/fund-trail-view-persistence` and the `getFundTrailViewData` API). The standalone HTML, when loaded outside the app, has no parent to message → empty diagram.
2. The shared page (`src/pages/SharedFundTrail.tsx`) renders the HTML inside an iframe with `sandbox="allow-scripts"` — no access to `localStorage`/parent — so even a self-bootstrapping HTML cannot read app state.

The previous version worked because the backend used to inline the dataset into `fund_trail_main.html`; the new flow externalises that data and relies on the live app to inject it.

### Fix strategy

Capture the **fully-hydrated** HTML at share time, not the raw ZIP entry.

- In `FundTrailViewer.tsx`, expose an existing-or-new `getFullHtml()` method via the same `postMessage` channel already used for `getFundTrailViewData`. The iframe responds with `document.documentElement.outerHTML` (which now contains the injected dataset as a `<script>` tag added during hydration) plus any required JSON blobs serialised inline.
- In `CaseAnalysisResults.tsx`, when the user clicks Share:
  1. Ask the live iframe for its hydrated HTML (await one round-trip).
  2. Pass that string as `fundTrailHtml` to `ShareFundTrailDialog`.
  3. Fall back to the raw ZIP HTML only if the iframe is not mounted (degraded but no worse than today).
- No change to the `create-fund-trail-share` edge function or `SharedFundTrail.tsx` is required — they already accept arbitrary HTML.

Validation: create a share, open in incognito, confirm the diagram renders and is interactive.

---

## 3) Forward `file_list.json` on every rerun

### Current state

- Result ZIPs now contain `file_list.json`. It is not extracted/forwarded on rerun.
- Two rerun paths exist:
  - **Add or Remove Files** → `src/pages/app/CaseUpload.tsx` (`handleStartAnalysis`, around lines 530–730). Already extracts and re-emits `grouping_logic.json`, `merge_config.json`, `timeline_config.json`, `header_mapping.json` into `configFiles`.
  - **Apply Changes on results page** → `src/pages/app/CaseAnalysisResults.tsx` (`handleApplyChanges`, around lines 472–597). Already re-emits `grouping_logic.json`, `merge_config.json`, `timeline_config.json` into `newZip`.

### Changes

**a. `CaseUpload.tsx` (Add/Remove Files path)**

- In `loadPreExistingFiles` (alongside the grouping_logic extraction at ~L534), also extract `file_list.json` from the previous result ZIP and store in a new `existingFileList` state.
- In `handleStartAnalysis`, when `isAddFilesMode && existingFileList`, push a `file_list.json` `File` into `configFiles` exactly like `grouping_logic.json`.

**b. `CaseAnalysisResults.tsx` (Apply Changes path)**

- In `handleApplyChanges`, after the existing `merge_config.json` forwarding block (~L573), do the same for `file_list.json`:
  ```ts
  const prevFileList = analysisData.zipData.file("file_list.json");
  if (prevFileList) {
    const bytes = await prevFileList.async("arraybuffer");
    newZip.file("file_list.json", bytes);
  }
  ```
- Verbatim pass-through; no parsing.

### Notes

- No backend / edge-function / DB changes needed — backend already consumes config JSONs from the uploaded ZIP.
- No UI changes; this is a silent payload addition.

---

## Validation checklist (manual QA after build)

1. **Archive/Unarchive**
  - On list view: archive a Ready case → moves to Archived; dropdown now shows "Unarchive"; clicking restores it to Ready (case opens normally).
  - On case detail: the new Archive icon appears left of the Trash icon, same subtle styling. Clicking it toggles archive/unarchive without breaking other actions (delete still works).
2. **Share Fund Trail**
  - Open a Ready case → Transaction Flow Analysis → Share → copy link → open in incognito → diagram renders with data and is interactive.
3. **Rerun `file_list.json` forwarding**
  - Add or Remove Files rerun: inspect the assembled ZIP in DevTools network panel or backend logs — `file_list.json` is present.
  - Apply Changes rerun on results page: same check, `file_list.json` is present.
4. Existing flows unchanged: file upload, mapping, grouping edits, timeline edits, delete, KPIs, mismatch alerts, secure download, notifications.

---

## Files to touch

- `src/api/cases.ts` — add `restoreCaseStatus`.
- `src/components/app/CaseListView.tsx` — conditional Archive/Unarchive item.
- `src/pages/app/CaseDetail.tsx` — add Archive/Unarchive icon button; update local state on action.
- `src/components/app/FundTrailViewer.tsx` — add `getFullHtml` postMessage handler.
- `src/pages/app/CaseAnalysisResults.tsx` — request hydrated HTML before opening share dialog; forward `file_list.json` in `handleApplyChanges`.
- `src/pages/app/CaseUpload.tsx` — extract + forward `file_list.json` in Add/Remove Files mode.
- `src/i18n/locales/en.json`, `src/i18n/locales/hi.json` — add unarchive strings.

No DB migration. No backend / edge-function changes.