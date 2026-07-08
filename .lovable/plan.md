## Scope

Four adjustments to the beneficiary / POI / fund-trail transaction popups.

---

### RCA: why new fields (VPA / Phone No / Reference ID) are empty & why POI Type filter is missing

The Overall Beneficiaries table popup is opened from `src/components/app/ExcelViewer.tsx` (`handleBeneficiaryClick`, ~lines 200-385). That handler has its **own inline** extraction code for both the POI multi-file path (lines 278-290) and the single-file raw path (lines 355-372). Those inline blocks only project a small subset of columns and were never updated when the new fields were added to `src/utils/beneficiaryExtraction.ts`. Result:

- `transaction_type`, `vpa`, `phone_no`, `primary_ref_id` are always `""` on rows produced by ExcelViewer.
- The POI dialog's Type-filter chip is guarded by `uniqueTypes.length > 0`; since `transaction_type` is empty, no unique types exist, so the filter chip stays hidden. That's why the Type filter is present in code but invisible in the UI opened from Overall Beneficiaries.

Fix: replace both inline blocks in `ExcelViewer.handleBeneficiaryClick` with calls to the shared `loadPoiTransactions` and `loadRawTransactionsForOwner` helpers, which already populate every field. FundTrailDetailsPanel already uses the shared helpers, so it's unaffected.

---

### Change 1 & 2: Fields shown in popups

- **Remove Remittance Type** entirely from both dialogs (columns, CSV export, badge styling references) and from the `POITransactionRow` / `TransactionRow` types.
- Keep only **VPA ID, Phone No, Reference ID** as the new fields, in the confirmed order: `... Date, VPA ID, Phone No, Reference ID, Transaction Type, Source File ...`.
- Files: `src/components/app/BeneficiaryTransactionsDialog.tsx`, `src/components/app/POITransactionsDialog.tsx`, and `src/utils/beneficiaryExtraction.ts` (drop `remittance_type` from the extractor projections; keep `vpa`, `phone_no`, `primary_ref_id`, `transaction_type`).
- POI Type filter will automatically re-appear once `transaction_type` is populated via the ExcelViewer fix above.

### Change 3: "INTERNATIONAL TXN" special-case in Overall Beneficiaries & View Summary

Add a new helper `loadForexTransactions(zip, sourceFile?, hooks)` in `src/utils/beneficiaryExtraction.ts` that:

- Opens the target raw file (single file when `sourceFile` is known; when multi-file, scans every `raw_transactions_*.xlsx` in the ZIP and concatenates).
- Filters rows where `transaction_type` (case-insensitive, trimmed) equals `"FOREX"`.
- Ignores beneficiary / alias matching entirely.
- Returns rows in the same `TransactionRow` shape (so the existing non-POI dialog renders them).

Wire this into `ExcelViewer.handleBeneficiaryClick`:

- Before the current branching, if `beneficiaryName.trim().toUpperCase() === 'INTERNATIONAL TXN'`:
  - Always open `BeneficiaryTransactionsDialog` (non-POI dialog), never the POI dialog — even when `filesPresent > 1`.
  - When `filesPresent === 1`, resolve `sourceFile` via existing `findSourceFile(row)` and call `loadForexTransactions` for that single file.
  - When `filesPresent > 1`, call `loadForexTransactions` across all raw files in the ZIP.
  - Skip the Similar Names / alias expansion.

This handler is shared by both the top Overall Beneficiaries table and the per-file View Summary sheets rendered through ExcelViewer, so both entry points are covered by a single change.

### Change 4: Fund Trail node clicks

Edit `src/components/app/FundTrailDetailsPanel.tsx` `loadDataForTab`:

1. **`nodeType === 'extra'` branch** (new, checked first):
   - Never look at POI files, regardless of `connectedOwnerCount`.
   - For each connected owner, resolve the raw file via the same candidate order used today (`statementName`, `id`, `ownerName`) using a new helper `loadRawTransactionsForOwnerStartsWith(zip, prefix, ownerKey, hooks)`.
   - The helper reuses `findRawFile` from `beneficiaryExtraction.ts`, then filters rows where the `beneficiary` cell (uppercased, trimmed) **starts with** `payload.nodeId.trim().toUpperCase()` — no exact match, no alias expansion.
   - Concatenate results across all connected owners and render in the existing raw-transactions tab (`kind: "raw"`).

2. **`nodeType === 'beneficiary'` INTERNATIONAL TXN branch** (new, added inside the existing single-owner path only, per the spec):
   - When `connectedOwnerCount === 1` AND `entityName.trim().toUpperCase() === 'INTERNATIONAL TXN'`, call `loadForexTransactions` for the single owner's raw file instead of `loadRawTransactionsForOwner`.
   - `connectedOwnerCount > 1` keeps the current POI lookup unchanged (per user's spec: "still, if the number is greater than 1 then we search for the POI file, we will continue to do so").

No changes to the fund-trail iframe / graph itself.

---

### Files touched

- `src/utils/beneficiaryExtraction.ts` — drop `remittance_type`; add `loadForexTransactions` and `loadRawTransactionsForOwnerStartsWith`.
- `src/components/app/BeneficiaryTransactionsDialog.tsx` — remove Remittance Type column/CSV/type field; keep VPA/Phone/Reference ID.
- `src/components/app/POITransactionsDialog.tsx` — same removal; Type filter stays as-is (auto-visible once data flows).
- `src/components/app/ExcelViewer.tsx` — replace inline extractions with shared helpers; add INTERNATIONAL TXN special case.
- `src/components/app/FundTrailDetailsPanel.tsx` — add `extra` node branch and INTERNATIONAL TXN branch for single-owner beneficiary nodes.

### Out of scope

- The runtime "Maximum call stack size exceeded" preview error surfaced this turn is not touched by this plan; flagging in case you want it investigated separately.
- No backend / edge-function / SQL changes.
