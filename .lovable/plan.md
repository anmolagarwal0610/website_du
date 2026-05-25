## Goal

Listen for the new `fundtrail:nodeClick` event from the Fund Trail HTML iframe and render the matching beneficiary/POI transaction data inline (Chrome-style tabs) directly below the graph, inside the existing "Transaction Flow Analysis" card. No popup. Reuse the exact extraction logic the Overall Beneficiaries table already uses.

## Existing pieces being reused

- **Event transport** — `FundTrailViewer.tsx` already consumes `fundtrail:save` via both `window.addEventListener("message", ...)` (postMessage from iframe) and `iframe.contentWindow.addEventListener("fundtrail:save", ...)` (CustomEvent). Mirror both for the new type.
- **Extraction logic** — `ExcelViewer.handleBeneficiaryClick` (src/components/app/ExcelViewer.tsx ~L202–385) already implements the two branches:
  - `filesPresent > 1` → load `POI_<sanitized>.xlsx` (sanitize: `name.trim().replace(/[^\w.-]+/g, '_')`, with a normalized-fallback search across all `POI_*.xlsx`), parse, build `POITransactionRow[]`.
  - `filesPresent == 1` → load `raw_transactions_<sourceFile>.xlsx`, filter by `beneficiary` (lowercased) plus aliases from "Similar Names", build `TransactionRow[]`.
- **Table UIs** — `POITransactionsDialog` and `BeneficiaryTransactionsDialog` already render those rows with the exact columns, formatting and Download button. Their table bodies + download handler will be extracted into reusable presentational components so we can render them inline (not in a `<Dialog>`).

## Changes

### 1) `src/components/app/FundTrailViewer.tsx`

- Add an optional prop `onNodeClick?: (payload: NodeClickPayload) => void`.
- Inside the existing `message` listener, add a branch for `event.data?.type === "fundtrail:nodeClick"` that calls `onNodeClick?.(event.data.data)`.
- Inside the existing iframe `addEventListener` block, also attach a `"fundtrail:nodeClick"` CustomEvent listener that calls `onNodeClick?.(customEvent.detail)`.
- Log `console.log("Fund Trail Node Click received:", payload)` on receipt (per spec).

### 2) New file `src/utils/beneficiaryExtraction.ts`

Pure async helpers extracted verbatim from `ExcelViewer.handleBeneficiaryClick`:

- `loadPoiTransactions(zipData, beneficiaryName, caches)` → returns `{ matchedFileName, transactions: POITransactionRow[] }`.
- `loadRawTransactionsForOwner(zipData, beneficiaryName, ownerKey, aliases, caches)` → returns `{ matchedFileName, transactions: TransactionRow[] }`.
- Includes the same sanitizer/normalizer/source-file fallback already in ExcelViewer. ExcelViewer is refactored to call these helpers so the logic stays single-sourced.

### 3) New file `src/components/app/FundTrailDetailsPanel.tsx`

Tabbed details panel rendered below the Fund Trail viewer.

- Props: `payload | null` (latest click), `zipData`, plus cache setters/getters from parent.
- Internal state: `tabs: Array<{ nodeId, entityName, payload, status: 'loading'|'ready'|'error', kind: 'poi'|'raw'|'empty', poiRows?, rawRows?, error? }>`, `activeNodeId`.
- On new payload prop:
  1. If a tab with same `nodeId` exists → just activate it (no refetch).
  2. Else push a new tab (cap 10; evict oldest beyond that), set `loading`, kick off extraction:
    - `connectedOwnerCount === 0` → `kind: 'empty'`, status `ready`.
    - `connectedOwnerCount > 1` → call `loadPoiTransactions` → `kind: 'poi'`.
    - `connectedOwnerCount === 1` → derive `ownerKey = ownerName || statementName || id` (strip extension), call `loadRawTransactionsForOwner` → `kind: 'raw'`. Pass aliases as empty (we have no Similar Names row in this flow).
  3. De-dupe in-flight loads per `nodeId` (ref-based guard) so rapid clicks don't race.
- Tab bar: horizontally scrollable, label truncated with `title` tooltip on full name, small `×` close button. Closing the active tab activates the previous (or next, or hides the panel).
- Active tab content:
  - `loading` → spinner.
  - `error` → inline error message inside the tab body.
  - `empty` → "No connected statements found for this entity".
  - `poi` → reuses the POI table renderer (extracted from `POITransactionsDialog`), wrapped in a `max-h-[60vh] overflow-y-auto` container, with the same Download button (filename `POI_<entity>_transactions.csv` matching existing convention).
  - `raw` → reuses the raw transactions table renderer (extracted from `BeneficiaryTransactionsDialog`), same scroll wrapper and Download button.
- Active tab is styled with the design-system accent (matching the existing `TabsTrigger` look used elsewhere in this page).

### 4) Refactor existing dialogs

Split each of `BeneficiaryTransactionsDialog.tsx` and `POITransactionsDialog.tsx` into:

- A `…TableView` component (table + toolbar + download handler) — pure, no `<Dialog>`.
- The existing dialog wraps the `…TableView`, so the popup flow on Overall Beneficiaries is unchanged.
The new `FundTrailDetailsPanel` uses the `…TableView` components directly.

### 5) `src/pages/app/CaseAnalysisResults.tsx`

- Add state `const [fundTrailClickPayload, setFundTrailClickPayload] = useState<NodeClickPayload | null>(null);`.
- Pass `onNodeClick={setFundTrailClickPayload}` to both `<FundTrailViewer>` usages (tabs branch + single-graph branch).
- Below the entire `Tabs`/single-graph block (still inside the `<CardContent>` of the Transaction Flow Analysis card), render:
  ```tsx
  <FundTrailDetailsPanel
    payload={fundTrailClickPayload}
    zipData={analysisData.zipData}
    rawDataCache={rawDataCache}
    poiDataCache={poiDataCache}
    onCacheRawData={…}
    onCachePOIData={…}
  />
  ```
  Use the same cache maps already passed to `LazySummaryTableViewer` / `ExcelViewer` (they exist in this page).
- Panel is hidden (`return null`) when there are zero tabs.

### 6) Types

Add `src/types/fundTrail.ts` with `NodeClickPayload` (exact shape from spec) and re-export from both `FundTrailViewer` and `FundTrailDetailsPanel`.

## Out of scope

- No changes to the Fund Trail HTML itself.
- No changes to the Overall Beneficiaries popup behavior or any other flow.
- No persistence of tabs across refresh.  
  
The only visible change for the user is that now this table appears below the HTML graph when they click on a Node