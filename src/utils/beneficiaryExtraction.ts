import type JSZip from "jszip";
import { parseExcelFile, CellData } from "@/utils/excelParser";
import type { POITransactionRow } from "@/components/app/POITransactionsDialog";
import type { TransactionRow } from "@/components/app/BeneficiaryTransactionsDialog";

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
function findRawFile(zipData: JSZip, ownerKey: string): { name: string; file: JSZip.JSZipObject } | null {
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

/**
 * Load transactions from a single owner's raw file where transaction_type == 'FOREX'.
 * Used for the INTERNATIONAL TXN override (ignores beneficiary column and aliases).
 */
export async function loadForexTransactionsForOwner(
  zipData: JSZip,
  ownerKey: string,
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
  if (!rawData || rawData.length < 2) return { matchedFileName: found.name, transactions: [] };

  const header = rawData[0];
  const colMap: Record<string, number> = {};
  header.forEach((cell, idx) => {
    colMap[String(cell?.value || "").toLowerCase().trim()] = idx;
  });
  const typeIdx = colMap["transaction_type"];
  const beneficiaryColIdx = colMap["beneficiary"];
  if (typeIdx === undefined) return { matchedFileName: found.name, transactions: [] };

  const transactions: TransactionRow[] = [];
  for (let i = 1; i < rawData.length; i++) {
    const txRow = rawData[i];
    const txType = String(txRow[typeIdx]?.value || "").trim().toUpperCase();
    if (txType === "FOREX") {
      transactions.push({
        description: String(txRow[colMap["description"]]?.value || ""),
        debit: txRow[colMap["debit"]]?.value ?? "",
        credit: txRow[colMap["credit"]]?.value ?? "",
        balance: txRow[colMap["balance"]]?.value ?? "",
        beneficiary: beneficiaryColIdx !== undefined ? String(txRow[beneficiaryColIdx]?.value || "") : "",
        date: String(txRow[colMap["date"]]?.value || ""),
        transaction_type: String(txRow[typeIdx]?.value || ""),
        source_file: String(txRow[colMap["source_file"]]?.value || ""),
        vpa: String(txRow[colMap["vpa"]]?.value || ""),
        phone_no: String(txRow[colMap["phone_no"]]?.value || ""),
        primary_ref_id: String(txRow[colMap["primary_ref_id"]]?.value || ""),
      });
    }
  }
  return { matchedFileName: found.name, transactions };
}

/**
 * Load transactions from a single owner's raw file where the `beneficiary`
 * column (case-sensitive) startsWith the provided `nodeId`. No alias expansion.
 * Used for Fund Trail `extra` node clicks (e.g. "CASH CREDIT", "ATM DEBIT").
 */
export async function loadRawTransactionsStartsWith(
  zipData: JSZip,
  nodeId: string,
  ownerKey: string,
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
  if (!rawData || rawData.length < 2) return { matchedFileName: found.name, transactions: [] };

  const header = rawData[0];
  const colMap: Record<string, number> = {};
  header.forEach((cell, idx) => {
    colMap[String(cell?.value || "").toLowerCase().trim()] = idx;
  });
  const beneficiaryColIdx = colMap["beneficiary"];
  if (beneficiaryColIdx === undefined) return { matchedFileName: found.name, transactions: [] };

  const prefix = nodeId.trim();
  const transactions: TransactionRow[] = [];
  for (let i = 1; i < rawData.length; i++) {
    const txRow = rawData[i];
    const txBeneficiary = String(txRow[beneficiaryColIdx]?.value || "").trim();
    if (txBeneficiary.startsWith(prefix)) {
      transactions.push({
        description: String(txRow[colMap["description"]]?.value || ""),
        debit: txRow[colMap["debit"]]?.value ?? "",
        credit: txRow[colMap["credit"]]?.value ?? "",
        balance: txRow[colMap["balance"]]?.value ?? "",
        beneficiary: txBeneficiary,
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