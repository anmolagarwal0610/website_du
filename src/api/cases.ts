import { supabase } from "@/integrations/supabase/client";

export type CaseStatus = 'Draft' | 'Processing' | 'Ready' | 'Archived' | 'Failed' | 'Timeout' | 'Review';
export type AnalysisMode = 'hitl' | 'direct';
export type HitlStage = 'initial_parse' | 'review' | 'final_analysis' | null;

export interface CaseRecord {
  id: string;
  org_id: string | null;
  creator_id: string;
  name: string;
  description: string | null;
  color_hex: string;
  tags: string[] | null;
  status: CaseStatus;
  created_at: string;
  updated_at: string;
  result_zip_url?: string;
  previous_result_zip_url?: string;
  analysis_status?: 'pending' | 'processing' | 'completed' | 'failed';
  analysis_mode?: AnalysisMode;
  hitl_stage?: HitlStage;
  csv_zip_url?: string;
  input_zip_url?: string;
  merge_config?: any;
}

export interface CaseCsvFileRecord {
  id: string;
  case_id: string;
  pdf_file_name: string;
  original_csv_url: string;
  corrected_csv_url?: string;
  is_corrected: boolean;
  created_at: string;
  updated_at: string;
}

export interface CaseFileRecord {
  id: string;
  case_id: string;
  file_name: string;
  file_url: string | null;
  type: 'upload' | 'result';
  uploaded_by: string;
  uploaded_at: string;
}

export interface EventRecord {
  id: string;
  case_id: string;
  type: 'created' | 'files_uploaded' | 'analysis_submitted' | 'analysis_ready' | 'note_added';
  payload: Record<string, any> | null;
  created_at: string;
}

// Retry utility function
async function retryOperation<T>(
  operation: () => Promise<T>,
  maxRetries: number = 3,
  delayMs: number = 1000
): Promise<T> {
  let lastError: Error | null = null;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error as Error;
      if (attempt < maxRetries - 1) {
        await new Promise(resolve => setTimeout(resolve, delayMs * (attempt + 1)));
      }
    }
  }
  
  throw lastError;
}

export const getCases = async () => {
  return retryOperation(async () => {
    const { data, error } = await supabase
      .from("cases")
      .select("*")
      .order("updated_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as CaseRecord[];
  });
};

export const createCase = async (payload: {
  name: string;
  description?: string;
  color_hex: string;
  tags: string[];
}) => {
  const { data: auth } = await supabase.auth.getUser();
  const creator_id = auth.user?.id;
  if (!creator_id) throw new Error("Not authenticated");

  const { data, error } = await supabase
    .from("cases")
    .insert({
      name: payload.name,
      description: payload.description || null,
      color_hex: payload.color_hex,
      tags: payload.tags ?? [],
      status: "Draft" as any, // Cast to bypass type until DB types regenerate
      creator_id,
      org_id: null,
    })
    .select()
    .maybeSingle();

  if (error) throw error;
  return data as CaseRecord;
};

export const updateCaseStatus = async (caseId: string, status: CaseStatus) => {
  // When archiving, remember the prior status so unarchive can restore it exactly.
  const updatePayload: Record<string, any> = { status };
  if (status === "Archived") {
    const { data: current } = await supabase
      .from("cases")
      .select("status")
      .eq("id", caseId)
      .maybeSingle();
    const currentStatus = (current as any)?.status as CaseStatus | undefined;
    if (currentStatus && currentStatus !== "Archived") {
      updatePayload.pre_archive_status = currentStatus;
    }
  }
  const { data, error } = await supabase
    .from("cases")
    .update(updatePayload as any)
    .eq("id", caseId)
    .select()
    .maybeSingle();
  if (error) throw error;
  return data as CaseRecord | null;
};

// Restore an archived case back to a sensible non-archived status.
// We infer the target from existing columns so no schema change is needed.
export const restoreCaseStatus = async (caseId: string) => {
  const { data: row, error: fetchErr } = await supabase
    .from("cases")
    .select("result_zip_url, csv_zip_url, hitl_stage, pre_archive_status")
    .eq("id", caseId)
    .maybeSingle();
  if (fetchErr) throw fetchErr;

  let target: CaseStatus = "Draft";
  const r = row as any;
  const validStatuses: CaseStatus[] = ["Draft", "Processing", "Ready", "Failed", "Timeout", "Review"];
  if (r?.pre_archive_status && validStatuses.includes(r.pre_archive_status)) {
    target = r.pre_archive_status as CaseStatus;
  } else if (r?.result_zip_url) {
    target = "Ready";
  } else if (r?.hitl_stage || r?.csv_zip_url) {
    target = "Review";
  }

  // Restore status and clear the pre_archive_status snapshot.
  const { data, error } = await supabase
    .from("cases")
    .update({ status: target, pre_archive_status: null } as any)
    .eq("id", caseId)
    .select()
    .maybeSingle();
  if (error) throw error;
  return data as CaseRecord | null;
};

export const updateCaseWithResults = async (caseId: string, resultZipUrl: string) => {
  const { data, error } = await supabase
    .from("cases")
    .update({ 
      result_zip_url: resultZipUrl, 
      status: 'Ready' as any, // Cast to bypass type until DB types regenerate
      analysis_status: 'completed'
    })
    .eq("id", caseId)
    .select()
    .maybeSingle();
  if (error) throw error;
  return data as CaseRecord | null;
};

export const addEvent = async (caseId: string, type: EventRecord["type"], payload?: Record<string, any>) => {
  const { data, error } = await supabase
    .from("events")
    .insert({
      case_id: caseId,
      type,
      payload: payload ?? {},
    })
    .select()
    .maybeSingle();
  if (error) throw error;
  return data as EventRecord | null;
};

export const addFiles = async (caseId: string, files: { name: string; url?: string }[]) => {
  const { data: auth } = await supabase.auth.getUser();
  const uploaded_by = auth.user?.id;
  if (!uploaded_by) throw new Error("Not authenticated");

  if (!files.length) return [];
  
  if (process.env.NODE_ENV === 'development') {
    console.log(`[addFiles] Called for case ${caseId} with ${files.length} files`);
  }
  
  // Check for existing files to prevent duplicates
  const { data: existingFiles } = await supabase
    .from("case_files")
    .select("file_name")
    .eq("case_id", caseId)
    .in("file_name", files.map(f => f.name));
  
  const existingNames = new Set(existingFiles?.map(f => f.file_name) || []);
  const newFiles = files.filter(f => !existingNames.has(f.name));
  
  if (!newFiles.length) {
    return [];
  }
  
  const toInsert = newFiles.map((f) => ({
    case_id: caseId,
    file_name: f.name,
    file_url: f.url || null,
    type: "upload" as const,
    uploaded_by,
  }));
  
  const { data, error } = await supabase.from("case_files").insert(toInsert).select();
  if (error) throw error;
  
  return (data ?? []) as CaseFileRecord[];
};

export const getCaseById = async (id: string) => {
  return retryOperation(async () => {
    const { data, error } = await supabase.from("cases").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return data as CaseRecord | null;
  });
};

export const getCaseFiles = async (caseId: string) => {
  return retryOperation(async () => {
    const { data, error } = await supabase.from("case_files").select("*").eq("case_id", caseId).order("uploaded_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as CaseFileRecord[];
  });
};

export const getCaseEvents = async (caseId: string) => {
  return retryOperation(async () => {
    const { data, error } = await supabase.from("events").select("*").eq("case_id", caseId).order("created_at", { ascending: true });
    if (error) throw error;
    return (data ?? []) as EventRecord[];
  });
};

export const deleteCase = async (caseId: string) => {
  const { error } = await supabase.from("cases").delete().eq("id", caseId);
  if (error) throw error;
  return true;
};

// CSV file management functions
export const getCaseCsvFiles = async (caseId: string) => {
  const { data, error } = await supabase
    .from('case_csv_files')
    .select('*')
    .eq('case_id', caseId)
    .order('pdf_file_name', { ascending: true });

  if (error) throw error;
  return (data ?? []) as CaseCsvFileRecord[];
};

export const addCsvFile = async (caseId: string, pdfFileName: string, originalCsvUrl: string) => {
  const { error } = await supabase
    .from('case_csv_files')
    .insert({
      case_id: caseId,
      pdf_file_name: pdfFileName,
      original_csv_url: originalCsvUrl,
      is_corrected: false
    });

  if (error) throw error;
};

export const updateCsvFile = async (csvFileId: string, correctedCsvUrl: string) => {
  const { error } = await supabase
    .from('case_csv_files')
    .update({
      corrected_csv_url: correctedCsvUrl,
      is_corrected: true
    })
    .eq('id', csvFileId);

  if (error) throw error;
};

export const updateCaseHitlStage = async (caseId: string, stage: HitlStage, csvZipUrl?: string) => {
  const updateData: any = { hitl_stage: stage };
  if (csvZipUrl !== undefined) {
    updateData.csv_zip_url = csvZipUrl;
  }

  const { error } = await supabase
    .from('cases')
    .update(updateData)
    .eq('id', caseId);

  if (error) throw error;
};

// Update case with new results while preserving previous result URL
export const updateCaseResultWithHistory = async (caseId: string, newResultZipUrl: string) => {
  // First, get the current result URL to move to previous
  const { data: currentCase, error: fetchError } = await supabase
    .from('cases')
    .select('result_zip_url')
    .eq('id', caseId)
    .maybeSingle();

  if (fetchError) throw fetchError;

  // Update: move current result to previous, set new result
  const { data, error } = await supabase
    .from('cases')
    .update({
      previous_result_zip_url: currentCase?.result_zip_url || null,
      result_zip_url: newResultZipUrl,
      status: 'Ready' as any, // Cast to bypass type until DB types regenerate
      analysis_status: 'completed'
    })
    .eq('id', caseId)
    .select()
    .maybeSingle();

  if (error) throw error;
  return data as CaseRecord | null;
};

// Helper to extract base filename without extension (case-insensitive)
export const getFileBaseName = (fileName: string): string => {
  return fileName.replace(/\.(pdf|xlsx?|csv|png|jpe?g|webp)$/i, '').toLowerCase();
};

// Delete a single case file from database and storage
export const deleteCaseFile = async (caseId: string, fileName: string) => {
  const { data: auth } = await supabase.auth.getUser();
  const user_id = auth.user?.id;
  if (!user_id) throw new Error("Not authenticated");

  // Delete from database
  const { error: dbError } = await supabase
    .from("case_files")
    .delete()
    .eq("case_id", caseId)
    .eq("file_name", fileName);
  
  if (dbError) throw dbError;

  // Delete from storage (ignore errors - file might already be gone)
  const filePath = `${user_id}/${caseId}/${fileName}`;
  await supabase.storage.from('case-files').remove([filePath]);
  
  return true;
};

// Delete case files by matching base names (extension-agnostic)
export const deleteCaseFilesByBaseName = async (caseId: string, baseNames: string[]) => {
  if (baseNames.length === 0) return 0;
  
  // Fetch all files for the case
  const files = await getCaseFiles(caseId);
  
  // Find files whose base names match
  const filesToDelete = files.filter(f => 
    baseNames.includes(getFileBaseName(f.file_name))
  );
  
  // Delete each matching file
  let deletedCount = 0;
  for (const file of filesToDelete) {
    try {
      await deleteCaseFile(caseId, file.file_name);
      deletedCount++;
    } catch (error) {
      console.error(`Failed to delete file ${file.file_name}:`, error);
    }
  }
  
  return deletedCount;
};
