## Goal

Make the POI and non-POI beneficiary transaction dialogs consistent, and surface four new fields (`remittance_type`, `vpa`, `phone_no`, `primary_ref_id`) coming from `POI_*.xlsx` and `raw_transactions_*.xlsx`.

## Changes

### 1. `src/utils/beneficiaryExtraction.ts`

Extend both extractors to read the new columns from the sheet header (case-insensitive keys already lowercased), pulling:

- `vpa`
- `phone_no`
- `primary_ref_id`
- `remittance_type`
- `transaction_type` (add to POI extractor — currently only in raw extractor)

Populate them on every returned row, defaulting to `""` when missing so old zips still work.

### 2. `src/components/app/POITransactionsDialog.tsx`

- Extend `POITransactionRow` with `transaction_type`, `vpa`, `phone_no`, `primary_ref_id`, `remittance_type` (all optional strings).
- Add the same **Transaction Type multi-select** and **Date Range** filter block from `BeneficiaryTransactionsDialog` (identical UI, same filter/reset semantics, badge count "N of M").
- Reuse the same `parseTransactionDate`, `uniqueTypes`, `filteredTransactions`, `getTransactionTypeBadgeClass` logic.
- Update `selectedTxIndices` to index into `filteredTransactions` (mapping back to the original index for trace lookup — mirror the non-POI dialog).
- Update the table columns to the unified sequence:
`Description | Suspicious Reason | Debit | Credit | Balance | Date | VPA ID | Phone No | Reference ID | Transaction Type | Remittance Type | Beneficiary | Source File | Select`
- Update the CSV export headers/rows to match.

### 3. `src/components/app/BeneficiaryTransactionsDialog.tsx`

- Extend `TransactionRow` with `vpa`, `phone_no`, `primary_ref_id`, `remittance_type` (optional).
- Update the table columns to the unified sequence:
`Description | Debit | Credit | Balance | Beneficiary | Date | VPA ID | Phone No | Reference ID | Transaction Type | Remittance Type | Source File | Select Transaction`
(inserts the four new columns between Date and Transaction Type, per the requested placement).
- Update CSV export headers/rows to match.

### 4. No other call sites need to change

5. add filters for POI pop-up which are there in any other beneficiary transaction pop-up and also update the filters and add Forex in Type Filter (as transaction type will have that field now)

`SummaryTableViewer`, `ExcelViewer`, `FundTrailDetailsPanel` already pass rows through the extractor utility — they inherit the new fields automatically. Missing columns render as `-`.

## Technical notes

- Column widths get retuned to keep the table readable at `min-w-[1200px]` (POI) / `min-w-[1300px]` (non-POI); new cells use `text-xs text-muted-foreground` with `truncate max-w-[110px]` + `title` for overflow.
- The four new cells render `-` when empty so the layout stays consistent between POI and non-POI dialogs regardless of source file provenance.
- No backend / edge function changes; purely a UI + parser-projection change driven by additional header lookups.

## Out of scope

- Search/sort on the new columns
- Any change to raw/POI file generation on the backend
- Trace transaction modal internals