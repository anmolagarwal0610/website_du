import { useEffect, useRef, useState, useCallback } from "react";
import type JSZip from "jszip";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, X, Download, CreditCard, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";
import type { CellData } from "@/utils/excelParser";
import type { FundTrailNodeClickPayload } from "@/types/fundTrail";
import type { POITransactionRow } from "./POITransactionsDialog";
import type { TransactionRow } from "./BeneficiaryTransactionsDialog";
import {
  loadPoiTransactions,
  loadRawTransactionsForOwner,
  loadForexTransactionsForOwner,
  loadRawTransactionsStartsWith,
} from "@/utils/beneficiaryExtraction";

interface FundTrailDetailsPanelProps {
  payload: FundTrailNodeClickPayload | null;
  zipData: JSZip | null | undefined;
  rawDataCache?: Map<string, CellData[][]>;
  poiDataCache?: Map<string, CellData[][]>;
  onCacheRawData?: (fileName: string, data: CellData[][]) => void;
  onCachePOIData?: (fileName: string, data: CellData[][]) => void;
}

type TabKind = "poi" | "raw" | "empty";
type TabStatus = "loading" | "ready" | "error";

interface DetailsTab {
  nodeId: string;
  entityName: string;
  payload: FundTrailNodeClickPayload;
  kind: TabKind;
  status: TabStatus;
  poiRows?: POITransactionRow[];
  rawRows?: TransactionRow[];
  error?: string;
  matchedFileName?: string | null;
}

const MAX_TABS = 10;

const formatAmount = (value: number | string): string => {
  if (value === null || value === undefined || value === "" || value === 0) return "-";
  const num = typeof value === "string" ? parseFloat(value.replace(/[₹$€£,\s]/g, "")) : value;
  if (isNaN(num) || num === 0) return "-";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
};

const formatDate = (value: string): string => {
  if (!value) return "-";
  const str = String(value).trim();
  if (str.includes("GMT") || str.includes("00:00:00")) {
    try {
      const date = new Date(str);
      if (!isNaN(date.getTime())) {
        const day = String(date.getDate()).padStart(2, "0");
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const year = String(date.getFullYear()).slice(-2);
        return `${day}/${month}/${year}`;
      }
    } catch {
      // fallthrough
    }
  }
  return str;
};

const downloadCsv = (filename: string, headers: string[], rows: (string | number)[][]) => {
  const csvContent = [
    headers.join(","),
    ...rows.map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")),
  ].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
  toast({ title: "CSV downloaded successfully" });
};

function RawTransactionsTable({ rows, entityName }: { rows: TransactionRow[]; entityName: string }) {
  const handleDownload = () => {
    if (rows.length === 0) return;
    downloadCsv(
      `transactions_${entityName.replace(/\s+/g, "_")}.csv`,
      ["Description", "Debit", "Credit", "Balance", "Beneficiary", "Date", "Transaction Type", "Source File"],
      rows.map((tx) => [
        tx.description || "",
        String(tx.debit ?? ""),
        String(tx.credit ?? ""),
        String(tx.balance ?? ""),
        tx.beneficiary || "",
        tx.date || "",
        tx.transaction_type || "",
        tx.source_file || "",
      ])
    );
  };

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <CreditCard className="h-10 w-10 mb-2 opacity-30" />
        <p className="text-sm">No transactions found for "{entityName}".</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Badge variant="secondary" className="text-xs">
          {rows.length} {rows.length === 1 ? "transaction" : "transactions"}
        </Badge>
        <Button variant="outline" size="sm" onClick={handleDownload} className="gap-1.5">
          <Download className="h-4 w-4" />
          <span className="hidden sm:inline">Download CSV</span>
        </Button>
      </div>
      <div className="max-h-[60vh] overflow-y-auto overflow-x-auto rounded-md border">
        <table className="w-full text-sm table-auto min-w-[1000px]">
          <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur-sm">
            <tr className="border-b">
              <th className="px-3 py-3 text-left font-semibold w-[22%]">Description</th>
              <th className="px-3 py-3 text-right font-semibold w-[9%]">Debit</th>
              <th className="px-3 py-3 text-right font-semibold w-[9%]">Credit</th>
              <th className="px-3 py-3 text-right font-semibold w-[10%]">Balance</th>
              <th className="px-3 py-3 text-left font-semibold w-[12%]">Beneficiary</th>
              <th className="px-3 py-3 text-left font-semibold w-[10%]">Date</th>
              <th className="px-3 py-3 text-left font-semibold w-[12%]">Transaction Type</th>
              <th className="px-3 py-3 text-left font-semibold w-[16%]">Source File</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((tx, idx) => (
              <tr
                key={idx}
                className={cn(
                  "border-b border-border/50 hover:bg-muted/30 transition-colors",
                  idx % 2 === 0 ? "bg-background" : "bg-muted/10"
                )}
              >
                <td className="px-3 py-2.5">
                  <span className="text-xs leading-relaxed whitespace-normal" title={tx.description}>
                    {tx.description || "-"}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-xs">
                  <span
                    className={cn(
                      tx.debit && tx.debit !== 0 && tx.debit !== "0"
                        ? "text-red-600 dark:text-red-400"
                        : "text-muted-foreground"
                    )}
                  >
                    {formatAmount(tx.debit)}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-xs">
                  <span
                    className={cn(
                      tx.credit && tx.credit !== 0 && tx.credit !== "0"
                        ? "text-green-600 dark:text-green-400"
                        : "text-muted-foreground"
                    )}
                  >
                    {formatAmount(tx.credit)}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-xs font-medium">
                  {formatAmount(tx.balance)}
                </td>
                <td className="px-3 py-2.5 text-xs whitespace-normal" title={tx.beneficiary}>
                  {tx.beneficiary || "-"}
                </td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">{formatDate(tx.date)}</td>
                <td className="px-3 py-2.5 text-xs">{tx.transaction_type || "-"}</td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground truncate max-w-[200px]" title={tx.source_file || "-"}>
                  {tx.source_file || "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PoiTransactionsTable({ rows, entityName }: { rows: POITransactionRow[]; entityName: string }) {
  const handleDownload = () => {
    if (rows.length === 0) return;
    downloadCsv(
      `poi_transactions_${entityName.replace(/\s+/g, "_")}.csv`,
      ["Description", "Suspicious Reason", "Debit", "Credit", "Balance", "Date", "Beneficiary", "Source File"],
      rows.map((tx) => [
        tx.description || "",
        tx.suspicious_reason || "",
        String(tx.debit ?? ""),
        String(tx.credit ?? ""),
        String(tx.balance ?? ""),
        tx.date || "",
        tx.beneficiary || "",
        tx.source_file || "",
      ])
    );
  };

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <AlertTriangle className="h-10 w-10 mb-2 opacity-30" />
        <p className="text-sm">No POI transactions found for "{entityName}".</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Badge variant="secondary" className="text-xs bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
          {rows.length} POI {rows.length === 1 ? "tx" : "txs"}
        </Badge>
        <Button variant="outline" size="sm" onClick={handleDownload} className="gap-1.5">
          <Download className="h-4 w-4" />
          <span className="hidden sm:inline">Download CSV</span>
        </Button>
      </div>
      <div className="max-h-[60vh] overflow-y-auto overflow-x-auto rounded-md border">
        <table className="w-full text-sm table-auto min-w-[1000px]">
          <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur-sm">
            <tr className="border-b">
              <th className="px-3 py-3 text-left font-semibold w-[18%]">Description</th>
              <th className="px-3 py-3 text-left font-semibold w-[16%]">Suspicious Reason</th>
              <th className="px-3 py-3 text-right font-semibold w-[9%]">Debit</th>
              <th className="px-3 py-3 text-right font-semibold w-[9%]">Credit</th>
              <th className="px-3 py-3 text-right font-semibold w-[10%]">Balance</th>
              <th className="px-3 py-3 text-left font-semibold w-[8%]">Date</th>
              <th className="px-3 py-3 text-left font-semibold w-[14%]">Beneficiary</th>
              <th className="px-3 py-3 text-left font-semibold w-[16%]">Source File</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((tx, idx) => (
              <tr
                key={idx}
                className={cn(
                  "border-b border-border/50 hover:bg-muted/30 transition-colors",
                  idx % 2 === 0 ? "bg-background" : "bg-muted/10"
                )}
              >
                <td className="px-3 py-2.5">
                  <span className="text-xs leading-relaxed whitespace-normal break-words">
                    {tx.description || "-"}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <span className="text-xs leading-relaxed text-amber-700 dark:text-amber-400 whitespace-normal break-words">
                    {tx.suspicious_reason || "-"}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-xs">
                  <span
                    className={cn(
                      tx.debit && tx.debit !== 0 && tx.debit !== "0"
                        ? "text-red-600 dark:text-red-400"
                        : "text-muted-foreground"
                    )}
                  >
                    {formatAmount(tx.debit)}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-xs">
                  <span
                    className={cn(
                      tx.credit && tx.credit !== 0 && tx.credit !== "0"
                        ? "text-green-600 dark:text-green-400"
                        : "text-muted-foreground"
                    )}
                  >
                    {formatAmount(tx.credit)}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-xs font-medium">
                  {formatAmount(tx.balance)}
                </td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">{formatDate(tx.date)}</td>
                <td className="px-3 py-2.5 text-xs">
                  <span className="whitespace-normal break-words">{tx.beneficiary || "-"}</span>
                </td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">
                  <span className="whitespace-normal break-words">{tx.source_file || "-"}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function FundTrailDetailsPanel({
  payload,
  zipData,
  rawDataCache,
  poiDataCache,
  onCacheRawData,
  onCachePOIData,
}: FundTrailDetailsPanelProps) {
  const [tabs, setTabs] = useState<DetailsTab[]>([]);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const inFlightRef = useRef<Set<string>>(new Set());
  const lastPayloadRef = useRef<FundTrailNodeClickPayload | null>(null);

  const updateTab = useCallback((nodeId: string, patch: Partial<DetailsTab>) => {
    setTabs((prev) => prev.map((t) => (t.nodeId === nodeId ? { ...t, ...patch } : t)));
  }, []);

  const loadDataForTab = useCallback(
    async (p: FundTrailNodeClickPayload) => {
      if (!zipData) {
        updateTab(p.nodeId, { status: "error", error: "Result data not available" });
        return;
      }

      try {
        const isInternational = p.entityName.trim().toUpperCase() === "INTERNATIONAL TXN";

        // INTERNATIONAL TXN override (applies to both beneficiary and extra node types)
        if (isInternational) {
          if (p.connectedOwnerCount > 1) {
            const { matchedFileName, transactions } = await loadPoiTransactions(
              zipData,
              p.entityName,
              { poiDataCache, onCachePOIData }
            );
            updateTab(p.nodeId, { status: "ready", kind: "poi", poiRows: transactions, matchedFileName });
            return;
          }
          if (p.connectedOwnerCount === 1) {
            const owner = p.connectedOwners[0];
            const rawCandidates = [owner?.statementName, owner?.id, owner?.ownerName]
              .map((v) => (v || "").trim())
              .filter(Boolean);
            let matchedFileName: string | null = null;
            let transactions: TransactionRow[] = [];
            for (const candidate of rawCandidates) {
              const res = await loadForexTransactionsForOwner(zipData, candidate, { rawDataCache, onCacheRawData });
              if (res.matchedFileName) {
                matchedFileName = res.matchedFileName;
                transactions = res.transactions;
                break;
              }
            }
            updateTab(p.nodeId, { status: "ready", kind: "raw", rawRows: transactions, matchedFileName });
            return;
          }
          updateTab(p.nodeId, { status: "ready", kind: "empty" });
          return;
        }

        // Extra node type: startsWith match across all connected owners' raw files
        if (p.nodeType === "extra") {
          if (p.connectedOwnerCount === 0) {
            updateTab(p.nodeId, { status: "ready", kind: "empty" });
            return;
          }
          const aggregated: TransactionRow[] = [];
          const matchedFiles: string[] = [];
          for (const owner of p.connectedOwners) {
            const rawCandidates = [owner?.statementName, owner?.id, owner?.ownerName]
              .map((v) => (v || "").trim())
              .filter(Boolean);
            for (const candidate of rawCandidates) {
              const res = await loadRawTransactionsStartsWith(
                zipData,
                p.nodeId,
                candidate,
                { rawDataCache, onCacheRawData }
              );
              if (res.matchedFileName) {
                if (!matchedFiles.includes(res.matchedFileName)) matchedFiles.push(res.matchedFileName);
                aggregated.push(...res.transactions);
                break;
              }
            }
          }
          updateTab(p.nodeId, {
            status: "ready",
            kind: "raw",
            rawRows: aggregated,
            matchedFileName: matchedFiles.join(", ") || null,
          });
          return;
        }

        if (p.connectedOwnerCount === 0) {
          updateTab(p.nodeId, { status: "ready", kind: "empty" });
          return;
        }

        if (p.connectedOwnerCount > 1) {
          const { matchedFileName, transactions } = await loadPoiTransactions(
            zipData,
            p.entityName,
            { poiDataCache, onCachePOIData }
          );
          updateTab(p.nodeId, {
            status: "ready",
            kind: "poi",
            poiRows: transactions,
            matchedFileName,
          });
          return;
        }

        // Single owner
        const owner = p.connectedOwners[0];
        // Prefer statementName / id (file basename) over ownerName, because
        // raw_transactions_*.xlsx files are keyed off the source statement
        // filename, not the human owner name. e.g. owner "SAHIL" maps to
        // raw_transactions_sahil_statement.xlsx, not raw_transactions_SAHIL.xlsx.
        const rawCandidates = [owner?.statementName, owner?.id, owner?.ownerName]
          .map((v) => (v || "").trim())
          .filter(Boolean);
        if (rawCandidates.length === 0) {
          updateTab(p.nodeId, { status: "ready", kind: "empty" });
          return;
        }
        let matchedFileName: string | null = null;
        let transactions: TransactionRow[] = [];
        for (const candidate of rawCandidates) {
          const res = await loadRawTransactionsForOwner(
            zipData,
            p.entityName,
            candidate,
            [],
            { rawDataCache, onCacheRawData }
          );
          if (res.matchedFileName) {
            matchedFileName = res.matchedFileName;
            transactions = res.transactions;
            break;
          }
        }
        updateTab(p.nodeId, {
          status: "ready",
          kind: "raw",
          rawRows: transactions,
          matchedFileName,
        });
      } catch (err: any) {
        console.error("[FundTrailDetailsPanel] extraction failed", err);
        updateTab(p.nodeId, {
          status: "error",
          error: err?.message || "Failed to load transactions",
        });
      } finally {
        inFlightRef.current.delete(p.nodeId);
      }
    },
    [zipData, poiDataCache, rawDataCache, onCachePOIData, onCacheRawData, updateTab]
  );

  // React to new payload
  useEffect(() => {
    if (!payload) return;
    // Dedupe consecutive identical payload references
    if (lastPayloadRef.current === payload) return;
    lastPayloadRef.current = payload;

    setTabs((prev) => {
      const existing = prev.find((t) => t.nodeId === payload.nodeId);
      if (existing) {
        return prev;
      }
      const newTab: DetailsTab = {
        nodeId: payload.nodeId,
        entityName: payload.entityName,
        payload,
        kind: "empty",
        status: "loading",
      };
      const next = [...prev, newTab];
      if (next.length > MAX_TABS) next.shift();
      return next;
    });
    setActiveNodeId(payload.nodeId);

    if (!inFlightRef.current.has(payload.nodeId)) {
      const exists = tabs.some((t) => t.nodeId === payload.nodeId);
      if (!exists) {
        inFlightRef.current.add(payload.nodeId);
        // defer to next tick so the tab exists in state
        setTimeout(() => loadDataForTab(payload), 0);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload]);

  const closeTab = (nodeId: string) => {
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.nodeId === nodeId);
      if (idx === -1) return prev;
      const next = prev.filter((t) => t.nodeId !== nodeId);
      if (activeNodeId === nodeId) {
        const fallback = next[idx - 1] || next[idx] || null;
        setActiveNodeId(fallback?.nodeId ?? null);
      }
      return next;
    });
  };

  if (tabs.length === 0) return null;

  const activeTab = tabs.find((t) => t.nodeId === activeNodeId) || tabs[0];

  return (
    <div className="mt-6 border-t pt-4">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="text-sm font-semibold text-foreground">Node Details</h3>
        <span className="text-xs text-muted-foreground">
          Click a beneficiary / extra node in the graph to inspect transactions
        </span>
      </div>

      {/* Tab bar - Chrome style */}
      <div className="flex items-end gap-1 overflow-x-auto border-b mb-3">
        {tabs.map((tab) => {
          const isActive = tab.nodeId === activeTab.nodeId;
          return (
            <div
              key={tab.nodeId}
              role="button"
              onClick={() => setActiveNodeId(tab.nodeId)}
              title={tab.entityName}
              className={cn(
                "group flex items-center gap-1.5 px-3 py-2 text-xs cursor-pointer rounded-t-md border border-b-0 transition-colors max-w-[220px] shrink-0",
                isActive
                  ? "bg-background border-border text-foreground font-medium -mb-px"
                  : "bg-muted/40 border-transparent text-muted-foreground hover:bg-muted/70"
              )}
            >
              {tab.status === "loading" && <Loader2 className="h-3 w-3 animate-spin shrink-0" />}
              <span className="truncate">{tab.entityName}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.nodeId);
                }}
                className="ml-1 rounded p-0.5 opacity-60 hover:opacity-100 hover:bg-muted shrink-0"
                aria-label={`Close ${tab.entityName}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Active tab content */}
      <div>
        {activeTab.status === "loading" && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground mr-2" />
            <span className="text-sm text-muted-foreground">Loading transactions...</span>
          </div>
        )}
        {activeTab.status === "error" && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {activeTab.error || "Failed to load data for this entity."}
          </div>
        )}
        {activeTab.status === "ready" && activeTab.kind === "empty" && (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <CreditCard className="h-10 w-10 mb-2 opacity-30" />
            <p className="text-sm">No connected statements found for this entity.</p>
          </div>
        )}
        {activeTab.status === "ready" && activeTab.kind === "poi" && (
          <PoiTransactionsTable rows={activeTab.poiRows || []} entityName={activeTab.entityName} />
        )}
        {activeTab.status === "ready" && activeTab.kind === "raw" && (
          <RawTransactionsTable rows={activeTab.rawRows || []} entityName={activeTab.entityName} />
        )}
      </div>
    </div>
  );
}