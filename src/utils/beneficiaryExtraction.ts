import type JSZip from "jszip";
import { parseExcelFile, CellData } from "@/utils/excelParser";
import type { POITransactionRow } from "@/components/app/POITransactionsDialog";
import type { TransactionRow } from "@/components/app/BeneficiaryTransactionsDialog";
import { listPreviousRawEntries } from "@/utils/rawFiles";

// Mirror backend: re.sub(r'[^\w.-]+', '_', beneficiary.strip())
export const sanitizeBeneficiaryName = (name: string): string =>
  name.trim().replace(/[^\w.-]+/g, "_");

// Normalize for fuzzy fallback matching (remove all non-alphanumeric)
export const normalizeForMatch = (str: string): string =>
  str.toLowerCase().replace(/[^a-z0-9]/g, "");

const stripExt = (s: string): string =>
  s.replace(/\.(pdf|csv|xlsx?)$/i, "");

interface CacheHooks {
  rawDataCache?: Map<string, CellData[][]>;
  poiDataCache?: Map<string, CellData[][]>;
  onCacheRawData?: (fileName: string, data: CellData[][]) => void;
  onCachePOIData?: (fileName: string, data: CellData[][]) => void;
}

export interface PoiExtractionResult {
  matchedFileName: string | null;
  transactions: POITransactionRow[];
}

export async function loadPoiTransactions(
  zipData: JSZip,
  beneficiaryName: string,
  hooks: CacheHooks = {}
): Promise<PoiExtractionResult> {
  const safeBeneficiary = sanitizeBeneficiaryName(beneficiaryName);
  const expectedPoiFileName = `POI_${safeBeneficiary}.xlsx`;

  let poiFile = zipData.file(expectedPoiFileName);
  let matchedFileName: string | null = expectedPoiFileName;

  if (!poiFile) {
    const normalizedBeneficiary = normalizeForMatch(beneficiaryName);
    const allPoiFiles = Object.keys(zipData.files).filter(
      (name) => name.startsWith("POI_") && name.endsWith(".xlsx")
    );
    const found = allPoiFiles.find((fileName) => {
      const namePart = fileName.replace(/^POI_/, "").replace(/\.xlsx$/, "");
      return normalizeForMatch(namePart) === normalizedBeneficiary;
    });
    if (found) {
      matchedFileName = found;
      poiFile = zipData.file(found);
    } else {
      matchedFileName = null;
    }
  }

  if (!matchedFileName || !poiFile) {
    return { matchedFileName: null, transactions: [] };
  }

  let poiData: CellData[][] | null = null;
  if (hooks.poiDataCache?.has(matchedFileName)) {
    poiData = hooks.poiDataCache.get(matchedFileName)!;
  } else {
    const content = await poiFile.async("arraybuffer");
    poiData = await parseExcelFile(content);
    hooks.onCachePOIData?.(matchedFileName, poiData);
  }

  if (!poiData || poiData.length < 2) {
    return { matchedFileName, transactions: [] };
  }

  const header = poiData[0];
  const colMap: Record<string, number> = {};
  header.forEach((cell, idx) => {
    const h = String(cell?.value || "").toLowerCase().trim();
    colMap[h] = idx;
  });

  const transactions: POITransactionRow[] = [];
  for (let i = 1; i < poiData.length; i++) {
    const txRow = poiData[i];
    transactions.push({
      description: String(txRow[colMap["description"]]?.value || ""),
      suspicious_reason: String(txRow[colMap["suspicious_reason"]]?.value || ""),
      debit: txRow[colMap["debit"]]?.value ?? "",
      credit: txRow[colMap["credit"]]?.value ?? "",
      balance: txRow[colMap["balance"]]?.value ?? "",
      date: String(txRow[colMap["date"]]?.value || ""),
      beneficiary: String(txRow[colMap["beneficiary"]]?.value || ""),
      source_file: String(txRow[colMap["source_file"]]?.value || ""),
      transaction_type: String(txRow[colMap["transaction_type"]]?.value || ""),
      vpa: String(txRow[colMap["vpa"]]?.value || ""),
      phone_no: String(txRow[colMap["phone_no"]]?.value || ""),
      primary_ref_id: String(txRow[colMap["primary_ref_id"]]?.value || ""),
    });
  }

  return { matchedFileName, transactions };
}

export interface RawExtractionResult {
  matchedFileName: string | null;
  transactions: TransactionRow[];
}

/**
 * Find raw_transactions_<owner>.xlsx in the zip using flexible matching.
 * Tries: exact base, normalized base, and prefix/suffix variants.
 */
export function findRawFile(zipData: JSZip, ownerKey: string): { name: string; file: JSZip.JSZipObject } | null {
  const baseKey = stripExt(ownerKey).trim();
  const candidates = [
    `raw_transactions_${baseKey}.xlsx`,
    `raw_transactions_${baseKey.replace(/\s+/g, "_")}.xlsx`,
    `raw_transactions_${sanitizeBeneficiaryName(baseKey)}.xlsx`,
  ];

  for (const c of candidates) {
    const f = zipData.file(c);
    if (f) return { name: c, file: f };
  }

  // Fuzzy fallback: scan all raw_transactions_*.xlsx files
  const norm = normalizeForMatch(baseKey);
  const all = Object.keys(zipData.files).filter(
    (n) => n.startsWith("raw_transactions_") && n.endsWith(".xlsx")
  );
  for (const name of all) {
    const inner = name.replace(/^raw_transactions_/, "").replace(/\.xlsx$/, "");
    if (normalizeForMatch(inner) === norm) {
      const file = zipData.file(name);
      if (file) return { name, file };
    }
  }
  return null;
}

export async function loadRawTransactionsForOwner(
  zipData: JSZip,
  beneficiaryName: string,
  ownerKey: string,
  aliases: string[] = [],
  hooks: CacheHooks = {}
): Promise<RawExtractionResult> {
  const found = findRawFile(zipData, ownerKey);
  if (!found) return { matchedFileName: null, transactions: [] };

  let rawData: CellData[][] | null = null;
  if (hooks.rawDataCache?.has(found.name)) {
    rawData = hooks.rawDataCache.get(found.name)!;
  } else {
    const content = await found.file.async("arraybuffer");
    rawData = await parseExcelFile(content);
    hooks.onCacheRawData?.(found.name, rawData);
  }

  if (!rawData || rawData.length < 2) {
    return { matchedFileName: found.name, transactions: [] };
  }

  const header = rawData[0];
  const colMap: Record<string, number> = {};
  header.forEach((cell, idx) => {
    const h = String(cell?.value || "").toLowerCase().trim();
    colMap[h] = idx;
  });

  const beneficiaryColIdx = colMap["beneficiary"];
  if (beneficiaryColIdx === undefined) {
    return { matchedFileName: found.name, transactions: [] };
  }

  const searchNames = new Set<string>();
  searchNames.add(beneficiaryName.toLowerCase().trim());
  aliases.forEach((a) => {
    const t = a.trim().toLowerCase();
    if (t) searchNames.add(t);
  });

  const transactions: TransactionRow[] = [];
  for (let i = 1; i < rawData.length; i++) {
    const txRow = rawData[i];
    const txBeneficiary = String(txRow[beneficiaryColIdx]?.value || "")
      .toLowerCase()
      .trim();
    if (searchNames.has(txBeneficiary)) {
      transactions.push({
        description: String(txRow[colMap["description"]]?.value || ""),
        debit: txRow[colMap["debit"]]?.value ?? "",
        credit: txRow[colMap["credit"]]?.value ?? "",
        balance: txRow[colMap["balance"]]?.value ?? "",
        beneficiary: String(txRow[beneficiaryColIdx]?.value || ""),
        date: String(txRow[colMap["date"]]?.value || ""),
        transaction_type: String(txRow[colMap["transaction_type"]]?.value || ""),
        source_file: String(txRow[colMap["source_file"]]?.value || ""),
        vpa: String(txRow[colMap["vpa"]]?.value || ""),
        phone_no: String(txRow[colMap["phone_no"]]?.value || ""),
        primary_ref_id: String(txRow[colMap["primary_ref_id"]]?.value || ""),
      });
    }
  }

  return { matchedFileName: found.name, transactions };
}

// ---------------------------------------------------------------------------
// Helpers added for INTERNATIONAL TXN (FOREX) and Fund Trail "extra" nodes.
// ---------------------------------------------------------------------------

async function loadRawFileRows(
  zipData: JSZip,
  entry: { name: string; file: JSZip.JSZipObject },
  hooks: CacheHooks
): Promise<CellData[][] | null> {
  if (hooks.rawDataCache?.has(entry.name)) {
    return hooks.rawDataCache.get(entry.name)!;
  }
  const content = await entry.file.async("arraybuffer");
  const data = await parseExcelFile(content);
  hooks.onCacheRawData?.(entry.name, data);
  return data;
}

function buildRawColMap(header: CellData[]): Record<string, number> {
  const colMap: Record<string, number> = {};
  header.forEach((cell, idx) => {
    const h = String(cell?.value || "").toLowerCase().trim();
    colMap[h] = idx;
  });
  return colMap;
}

function projectRawRow(txRow: CellData[], colMap: Record<string, number>): TransactionRow {
  const beneficiaryColIdx = colMap["beneficiary"];
  return {
    description: String(txRow[colMap["description"]]?.value || ""),
    debit: txRow[colMap["debit"]]?.value ?? "",
    credit: txRow[colMap["credit"]]?.value ?? "",
    balance: txRow[colMap["balance"]]?.value ?? "",
    beneficiary: String(txRow[beneficiaryColIdx]?.value || ""),
    date: String(txRow[colMap["date"]]?.value || ""),
    transaction_type: String(txRow[colMap["transaction_type"]]?.value || ""),
    source_file: String(txRow[colMap["source_file"]]?.value || ""),
    vpa: String(txRow[colMap["vpa"]]?.value || ""),
    phone_no: String(txRow[colMap["phone_no"]]?.value || ""),
    primary_ref_id: String(txRow[colMap["primary_ref_id"]]?.value || ""),
  };
}

export interface ForexExtractionResult {
  matchedFileNames: string[];
  transactions: TransactionRow[];
}

/**
 * Load all rows across the given raw file(s) whose transaction_type == "FOREX".
 * If `ownerKey` is provided, look up that single raw file; otherwise scan
 * every raw_transactions_*.xlsx in the ZIP (deduped via listPreviousRawEntries).
 */
export async function loadForexTransactions(
  zipData: JSZip,
  ownerKey: string | null,
  hooks: CacheHooks = {}
): Promise<ForexExtractionResult> {
  const targets: { name: string; file: JSZip.JSZipObject }[] = [];

  if (ownerKey) {
    const found = findRawFile(zipData, ownerKey);
    if (found) targets.push(found);
  } else {
    for (const entry of listPreviousRawEntries(zipData)) {
      const file = zipData.file(entry.zipFileName);
      if (file) targets.push({ name: entry.zipFileName, file });
    }
  }

  const matchedFileNames: string[] = [];
  const transactions: TransactionRow[] = [];

  for (const target of targets) {
    const rawData = await loadRawFileRows(zipData, target, hooks);
    if (!rawData || rawData.length < 2) continue;
    const colMap = buildRawColMap(rawData[0]);
    const txTypeIdx = colMap["transaction_type"];
    if (txTypeIdx === undefined) continue;

    let matched = false;
    for (let i = 1; i < rawData.length; i++) {
      const txRow = rawData[i];
      const txType = String(txRow[txTypeIdx]?.value || "").trim().toUpperCase();
      if (txType === "FOREX") {
        transactions.push(projectRawRow(txRow, colMap));
        matched = true;
      }
    }
    if (matched) matchedFileNames.push(target.name);
  }

  return { matchedFileNames, transactions };
}

/**
 * Load raw rows from a single owner's raw file whose beneficiary column
 * value starts with `prefix` (case-sensitive uppercase match). Used for
 * fund-trail "extra" nodes (e.g. "CASH CREDIT", "ATM DEBIT").
 */
export async function loadRawTransactionsForOwnerStartsWith(
  zipData: JSZip,
  ownerKey: string,
  prefix: string,
  hooks: CacheHooks = {}
): Promise<RawExtractionResult> {
  const found = findRawFile(zipData, ownerKey);
  if (!found) return { matchedFileName: null, transactions: [] };

  const rawData = await loadRawFileRows(zipData, found, hooks);
  if (!rawData || rawData.length < 2) {
    return { matchedFileName: found.name, transactions: [] };
  }

  const colMap = buildRawColMap(rawData[0]);
  const beneficiaryColIdx = colMap["beneficiary"];
  if (beneficiaryColIdx === undefined) {
    return { matchedFileName: found.name, transactions: [] };
  }

  const needle = prefix.trim().toUpperCase();
  if (!needle) return { matchedFileName: found.name, transactions: [] };

  const transactions: TransactionRow[] = [];
  for (let i = 1; i < rawData.length; i++) {
    const txRow = rawData[i];
    const txBeneficiary = String(txRow[beneficiaryColIdx]?.value || "").trim().toUpperCase();
    if (txBeneficiary.startsWith(needle)) {
      transactions.push(projectRawRow(txRow, colMap));
    }
  }

  return { matchedFileName: found.name, transactions };
}