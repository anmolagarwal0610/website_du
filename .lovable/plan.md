## Scope

Six connected changes across the beneficiary/POI transaction dialogs, the "View Summary" (ExcelViewer) drill-down, and the Fund Trail node-click panel.

---

### 1. POI dialog — add Transaction Type filter (Overall Beneficiaries top table)

`ExcelViewer.tsx` opens `POITransactionsDialog` for multi-file beneficiaries but its inline POI loader doesn't populate `transaction_type`, so the Type filter never appears. Fix:

- In `ExcelViewer.handleBeneficiaryClick`, when building POI rows, also read `transaction_type`, `vpa`, `phone_no`, `primary_ref_id` from `colMap` (mirror what `loadPoiTransactions` already does).
- The Type filter UI in `POITransactionsDialog.tsx` already exists — it will start appearing once `transaction_type` is populated.

---

### 2. RCA + fix for empty VPA / Phone No / Reference ID

**Root cause:** `ExcelViewer.tsx` (used by "View Summary" and the Overall Beneficiaries top-table clicks) has its own inline POI + raw extractors (lines ~280–289 and ~361–370). The earlier change only updated `src/utils/beneficiaryExtraction.ts`, so any flow that goes through `ExcelViewer` still drops the new columns. Data is present in the source Excel — it's simply never read.

**Fix (ExcelViewer.tsx `handleBeneficiaryClick`):**

- POI transaction push: add `vpa`, `phone_no`, `primary_ref_id`, `transaction_type` from `colMap`.
- Raw transaction push: add `vpa`, `phone_no`, `primary_ref_id` from `colMap`.
- Remove `remittance_type` end-to-end (see change 2b).

**2b. Remove `remittance_type` everywhere it was added:**

- `BeneficiaryTransactionsDialog.tsx`: drop the field from `TransactionRow`, table header/body, CSV headers + row export, and any badge/formatting.
- `POITransactionsDialog.tsx`: same — drop from `POITransactionRow`, table, CSV.
- `src/utils/beneficiaryExtraction.ts`: remove `remittance_type` from both extractors (`loadPoiTransactions`, `loadRawTransactionsForOwner`) and from the `POITransactionRow` / `TransactionRow` shape usage.

**Final column order (before Source):** `… Date, VPA ID, Phone No, Reference ID, Transaction Type, Source File …`

---

### 3. "INTERNATIONAL TXN" special-casing

Applies to both the "View Summary" drill-down (`ExcelViewer.handleBeneficiaryClick`) and the top table of Overall Beneficiaries.

Rule: when the clicked beneficiary name (case-insensitive, trimmed) equals `INTERNATIONAL TXN`:

- **Files Present > 1:** unchanged — open POI dialog with `POI_INTERNATIONAL_TXN.xlsx` (existing sanitize/fuzzy lookup).
- **Files Present == 1 (individual flow):** override the raw-file filter — instead of matching on `beneficiary` column and Alias members, open the raw file and return rows where `transaction_type` (case-insensitive) equals `FOREX`. Ignore the Similar Names column entirely.

Implementation:

- Introduce a helper `loadForexTransactionsForOwner(zipData, ownerKey, hooks)` in `beneficiaryExtraction.ts` that reuses the existing `findRawFile` + cache logic but filters by `transaction_type === 'FOREX'` and skips alias handling.
- In `ExcelViewer.handleBeneficiaryClick`, in the `else` (single-file) branch, detect `INTERNATIONAL TXN` and call the FOREX loader instead of the existing beneficiary-name filter.

---

### 4. Fund Trail — support `nodeType: "extra"` clicks + INTERNATIONAL TXN override

Location: `src/components/app/FundTrailDetailsPanel.tsx`, function `loadDataForTab`.

Current behaviour: only handles `connectedOwnerCount` (0 / 1 / >1) and always searches by `entityName` in the `beneficiary` column.

New logic (checked in this order):

**A. INTERNATIONAL TXN override** (applies for both `beneficiary` and `extra` node types)

- If `entityName === 'INTERNATIONAL TXN'`:
  - `connectedOwnerCount > 1` → existing POI flow (`POI_INTERNATIONAL_TXN.xlsx`).
  - `connectedOwnerCount == 1` → run the FOREX filter (change 3) against that single owner's raw file.

**B. `nodeType === 'extra'` (non-INTERNATIONAL)**

- Ignore `connectedOwnerCount` for routing; always search individual raw file(s) for every owner in `connectedOwners`.
- Matching rule: case-sensitive `**startsWith(nodeId)**` against the raw file's `beneficiary` column (not exact equality, no alias expansion). Example: `CASH CREDIT` matches `CASH CREDIT BY "THIRUNAVUKKARASU M"`; `ATM DEBIT` matches `ATM DEBIT "ATM CASH"`.
- Collect matches across all connected owners' raw files, tag each row with its `source_file`, and render in the existing raw transactions tab. If multiple owners, concatenate results.

**C. `nodeType === 'beneficiary'**` — unchanged (POI when >1 owner, raw beneficiary-name filter otherwise), except it still honors the INTERNATIONAL TXN override in A.

Implementation notes:

- Add a `loadRawTransactionsStartsWith(zipData, nodeId, ownerKey, hooks)` helper in `beneficiaryExtraction.ts` (same file lookup, different row predicate: `txBeneficiaryOriginalCase.startsWith(nodeId)`).
- In `FundTrailDetailsPanel`, add a small orchestrator that iterates `connectedOwners`, aggregates rows, and updates the tab with `kind: "raw"`. Keep the existing tab / cache plumbing.

---

## Technical Summary (files touched)

- `src/utils/beneficiaryExtraction.ts` — remove `remittance_type`; add `loadForexTransactionsForOwner`; add `loadRawTransactionsStartsWith`.
- `src/components/app/ExcelViewer.tsx` — populate new fields in inline POI + raw extractors; add INTERNATIONAL TXN branch (single-file → FOREX filter).
- `src/components/app/POITransactionsDialog.tsx` — drop `remittance_type` column/CSV/type.
- `src/components/app/BeneficiaryTransactionsDialog.tsx` — drop `remittance_type` column/CSV/type.
- `src/components/app/FundTrailDetailsPanel.tsx` — INTERNATIONAL TXN override, `extra` node startsWith logic across all connected owners.

No backend / DB / edge function changes. Clearly mention the changes made