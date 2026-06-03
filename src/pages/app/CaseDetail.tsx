import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getCaseById, getCaseFiles, getCaseEvents, deleteCase, updateCaseStatus, restoreCaseStatus, type CaseRecord, type CaseFileRecord, type EventRecord } from "@/api/cases";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import StatusBadge from "@/components/app/StatusBadge";
import { ArrowLeft, FileText, FileSpreadsheet, Clock, CheckCircle, Upload, Trash2, Download, AlertCircle, Eye, FileSearch, FileCheck, FilePlus, Loader2, Archive, ArchiveRestore } from "lucide-react";
import DocumentHead from "@/components/common/DocumentHead";
import DeleteCaseModal from "@/components/modals/DeleteCaseModal";
import CaseStatusMessage from "@/components/app/CaseStatusMessage";
import RetryAnalysisDialog from "@/components/app/RetryAnalysisDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import FilePreviewModal from "@/components/app/FilePreviewModal";
import { getCaseCsvFiles } from "@/api/cases";
import { AddFilesDialog } from "@/components/app/AddFilesDialog";
import { useResultFileStatus } from "@/hooks/useResultFileStatus";
import JSZip from "jszip";
import { getSubFileNames, getSubFilesFor } from "@/utils/mergeConfig";
import {
  loadOwnerMismatchAlerts,
  isSubMismatched,
  type OwnerMismatchAlerts,
} from "@/utils/ownerMismatchAlerts";
import { useSecureDownload } from "@/hooks/useSecureDownload";
import { tryOpenArtifactZip } from "@/lib/artifactZip";
import { openRemoteZip } from "@/lib/remoteZip";
export default function CaseDetail() {
  const { t } = useTranslation();
  const {
    id
  } = useParams<{
    id: string;
  }>();
  const navigate = useNavigate();
  const [case_, setCase] = useState<CaseRecord | null>(null);
  const [files, setFiles] = useState<CaseFileRecord[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isTogglingArchive, setIsTogglingArchive] = useState(false);
  const [csvFileCount, setCsvFileCount] = useState(0);
  const [previewFile, setPreviewFile] = useState<{ name: string; url: string } | null>(null);
  const [addFilesDialogOpen, setAddFilesDialogOpen] = useState(false);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [retryDialogOpen, setRetryDialogOpen] = useState(false);
  const [ownerAlerts, setOwnerAlerts] = useState<OwnerMismatchAlerts | null>(null);
  const { fetchFileForParsing, getSecureFileUrl } = useSecureDownload();
  
  // Check for secure result files (new flow where result_zip_url is null)
  const { hasResultFile: hasSecureResultFile } = useResultFileStatus(id);
  
  // Determine if results are available (legacy URL OR secure storage)
  const hasResults = !!(case_?.result_zip_url || hasSecureResultFile);

  // Merge config from the case row (set at upload time)
  const mergeConfig = (case_ as any)?.merge_config ?? null;
  const subFileNamesLower = getSubFileNames(mergeConfig);
  // Files visible in the flat list = top-level only (sub-files are hidden and shown via the "Merged" tooltip)
  const visibleFiles = files.filter((f) => !subFileNamesLower.has(f.file_name.toLowerCase()));

  // Helper to find a sub-file CaseFileRecord by name (case-insensitive)
  const findSubFileRecord = (name: string): CaseFileRecord | undefined =>
    files.find((f) => f.file_name.toLowerCase() === name.toLowerCase());

  // Fetch owner_mismatch_alerts.json from the result ZIP whenever results
  // become available. Silent on failure — tooltip just won't show red text.
  useEffect(() => {
    if (!id || !hasResults) return;
    let cancelled = false;
    (async () => {
      try {
        // 3-tier loader: artifact (lazy, only fetches owner_mismatch_alerts.json) →
        // streaming ZIP → legacy full download.
        let zip: JSZip | null = null;

        try {
          const artifactZip = await tryOpenArtifactZip(id);
          if (artifactZip) zip = artifactZip as unknown as JSZip;
        } catch (e) {
          console.warn("[CaseDetail] artifact path failed:", e);
        }

        if (!zip) {
          try {
            let signedUrl: string | null = null;
            try {
              const secure = await getSecureFileUrl(id, "result_zip");
              if (secure?.signedUrl) signedUrl = secure.signedUrl;
            } catch { /* fall through */ }
            if (!signedUrl) signedUrl = case_?.result_zip_url ?? null;
            if (signedUrl) zip = await openRemoteZip(signedUrl);
          } catch (e) {
            console.warn("[CaseDetail] streaming open failed:", e);
          }
        }

        if (!zip) {
          const buf = await fetchFileForParsing(id, case_?.result_zip_url, "result_zip");
          if (!buf || cancelled) return;
          zip = await new JSZip().loadAsync(buf);
        }

        if (cancelled) return;
        const alerts = await loadOwnerMismatchAlerts(zip);
        if (!cancelled) setOwnerAlerts(alerts);
      } catch (e) {
        console.warn("[CaseDetail] Failed to load owner mismatch alerts:", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, hasResults, case_?.result_zip_url, case_?.updated_at, fetchFileForParsing]);
  
  useEffect(() => {
    if (!id) return;
    Promise.all([
      getCaseById(id), 
      getCaseFiles(id), 
      getCaseEvents(id),
      getCaseCsvFiles(id)
    ]).then(([caseData, filesData, eventsData, csvFiles]) => {
      if (!caseData) {
        navigate("/app/dashboard");
        return;
      }
      setCase(caseData);
      setFiles(filesData);
      setEvents(eventsData);
      setCsvFileCount(csvFiles.length);
    }).catch(error => {
      console.error("Failed to load case:", error);
      toast({
        title: "Failed to load case",
        variant: "destructive"
      });
      navigate("/app/dashboard");
    }).finally(() => setLoading(false));
  }, [id, navigate]);

  // Realtime subscription for case updates (enables View Results without hard refresh)
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`case-detail-${id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'cases',
        filter: `id=eq.${id}`
      }, (payload) => {
        console.log('Realtime case update:', payload.new);
        setCase(payload.new as CaseRecord);
      })
      .subscribe();
    
    // Also subscribe to events for timeline updates
    const eventsChannel = supabase
      .channel(`case-events-${id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'events',
        filter: `case_id=eq.${id}`
      }, (payload) => {
        setEvents(prev => [...prev, payload.new as EventRecord]);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
      supabase.removeChannel(eventsChannel);
    };
  }, [id]);

  const getEventIcon = (event: EventRecord) => {
    const type = event.type;
    const payload = event.payload as any;
    
    switch (type) {
      case 'created':
        return <CheckCircle className="h-4 w-4" />;
      case 'files_uploaded':
        return <Upload className="h-4 w-4" />;
      case 'analysis_submitted':
        // Review completion stage
        if (payload?.stage === 'review_completed') {
          return <FileCheck className="h-4 w-4" />;
        }
        return <Clock className="h-4 w-4" />;
      case 'analysis_ready':
        // Initial parse complete (HITL stage)
        if (payload?.stage === 'initial-parse') {
          return <FileSearch className="h-4 w-4" />;
        }
        // Final analysis complete
        return <CheckCircle className="h-4 w-4" />;
      default:
        return <Clock className="h-4 w-4" />;
    }
  };
  
  const getEventTitle = (event: EventRecord) => {
    const type = event.type;
    const payload = event.payload as any;
    
    switch (type) {
      case 'created':
        return 'Case Created';
      case 'files_uploaded':
        return 'Files Uploaded';
      case 'analysis_submitted':
        // Review completion stage
        if (payload?.stage === 'review_completed') {
          return payload?.changes_made 
            ? 'Review Done - Submitted for Final Analysis - Changes Made'
            : 'Review Done - Submitted for Final Analysis - No Changes Made';
        }
        // Grouping reanalysis
        if (payload?.stage === 'grouping_reanalysis') {
          return 'Re-analysis Started - Grouping Changes Applied';
        }
        // HITL flow start
        if (payload?.mode === 'hitl') {
          return 'Analysis Started - HITL Flow';
        }
        // Direct flow start
        return 'Analysis Started';
      case 'analysis_ready':
        // Initial parse complete (HITL stage 1)
        if (payload?.stage === 'initial-parse') {
          return 'Report Prepared for Human Review';
        }
        // Final analysis complete (HITL stage 3 or direct complete)
        return 'Results Ready';
      case 'note_added':
        return 'Note Added';
      default:
        return type;
    }
  };
  const handleDeleteCase = async () => {
    if (!case_) return;
    try {
      await deleteCase(case_.id);
      toast({
        title: "Case deleted successfully"
      });
      navigate("/app/dashboard");
    } catch (error) {
      console.error("Failed to delete case:", error);
      toast({
        title: "Failed to delete case",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive"
      });
    }
  };

  const canPreview = (fileName: string): boolean => {
    const ext = fileName.toLowerCase().split('.').pop();
    return ['pdf', 'xlsx', 'xls', 'csv', 'jpg', 'jpeg', 'png', 'webp'].includes(ext || '');
  };

  const handlePreviewFile = async (file: CaseFileRecord) => {
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        throw new Error("Authentication required");
      }

      const filePath = `${user.id}/${case_?.id}/${file.file_name}`;
      
      const { data: signedUrlData, error } = await supabase.storage
        .from('case-files')
        .createSignedUrl(filePath, 3600);
      
      if (error || !signedUrlData) {
        throw new Error("Failed to generate preview URL");
      }

      setPreviewFile({ name: file.file_name, url: signedUrlData.signedUrl });
    } catch (error) {
      console.error("Failed to preview file:", error);
      toast({
        title: "Failed to preview file",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive"
      });
    }
  };

  const handleDownloadFile = async (file: CaseFileRecord) => {
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        throw new Error("Authentication required");
      }

      const filePath = `${user.id}/${case_?.id}/${file.file_name}`;
      
      const { data, error } = await supabase.storage
        .from('case-files')
        .download(filePath);
      
      if (error) {
        throw new Error(`Failed to download file: ${error.message}`);
      }

      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.file_name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      toast({
        title: "File downloaded successfully"
      });
    } catch (error) {
      console.error("Failed to download file:", error);
      toast({
        title: "Failed to download file",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive"
      });
    }
  };

  const handleDownloadAllFiles = async () => {
    if (files.length === 0 || !case_) return;
    
    setDownloadingAll(true);
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        throw new Error("Authentication required");
      }
      
      const zip = new JSZip();
      let filesAdded = 0;
      
      for (const file of files) {
        const filePath = `${user.id}/${case_.id}/${file.file_name}`;
        const { data, error } = await supabase.storage
          .from('case-files')
          .download(filePath);
        
        if (error || !data) {
          console.warn(`Failed to download ${file.file_name}:`, error);
          continue;
        }
        zip.file(file.file_name, data);
        filesAdded++;
      }
      
      if (filesAdded === 0) {
        throw new Error("No files could be downloaded");
      }
      
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${case_.name}_files.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      
      toast({
        title: `${filesAdded} file${filesAdded > 1 ? 's' : ''} downloaded`
      });
    } catch (error) {
      console.error("Failed to download files:", error);
      toast({
        title: "Failed to download files",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive"
      });
    } finally {
      setDownloadingAll(false);
    }
  };
  if (loading) {
    return <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <div className="text-lg font-medium mb-2">{t('caseDetail.loadingCase')}</div>
        </div>
      </div>;
  }
  if (!case_) {
    return null;
  }
  return <>
      <DocumentHead title={`${case_.name} - FinNavigator`} />
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="outline" size="sm" onClick={() => navigate('/app/dashboard')}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('caseDetail.back')}
          </Button>
        </div>

        {/* Case Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <span className="inline-block h-4 w-4 rounded-full" style={{
            backgroundColor: case_.color_hex
          }} />
            <h1 className="text-2xl font-semibold">{case_.name}</h1>
            <StatusBadge status={case_.status} />
          </div>
          <TooltipProvider>
            <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={isTogglingArchive}
                  onClick={async () => {
                    if (!case_ || isTogglingArchive) return;
                    setIsTogglingArchive(true);
                    try {
                      const isArchived = case_.status === 'Archived';
                      const updated = isArchived
                        ? await restoreCaseStatus(case_.id)
                        : await updateCaseStatus(case_.id, 'Archived');
                      if (updated) {
                        setCase(updated);
                      } else {
                        setCase({ ...case_, status: isArchived ? 'Ready' : 'Archived' } as CaseRecord);
                      }
                      toast({
                        title: isArchived ? t('cases.caseUnarchived') : t('cases.caseArchived'),
                        description: isArchived ? t('cases.caseUnarchivedDesc') : t('cases.caseArchivedDesc'),
                      });
                    } catch (err) {
                      console.error('Failed to toggle archive:', err);
                      toast({
                        title: t('errors.error'),
                        description: case_.status === 'Archived' ? t('cases.unarchiveError') : t('cases.archiveError'),
                        variant: 'destructive',
                      });
                    } finally {
                      setIsTogglingArchive(false);
                    }
                  }}
                  className="opacity-60 hover:opacity-100"
                >
                  {case_.status === 'Archived' ? (
                    <ArchiveRestore className="h-4 w-4" />
                  ) : (
                    <Archive className="h-4 w-4" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>{case_.status === 'Archived' ? t('cases.unarchive') : t('cases.archive')}</p>
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsDeleteModalOpen(true)}
                  className="opacity-60 hover:opacity-100"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Delete Case</p>
              </TooltipContent>
            </Tooltip>
            </div>
          </TooltipProvider>
        </div>

        {case_.description && <Card>
            <CardContent className="pt-6">
              <p className="text-muted-foreground">{case_.description}</p>
            </CardContent>
          </Card>}

        {/* Tags */}
        {case_.tags && case_.tags.length > 0 && <div className="flex flex-wrap gap-2">
            {case_.tags.map(tag => <Badge key={tag} variant="outline">
                {tag}
              </Badge>)}
          </div>}

        {/* Files - Full Width with 2-Column Grid */}
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                {t('caseDetail.files')} ({visibleFiles.length})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/* Download All Files */}
                {files.length > 0 && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleDownloadAllFiles}
                          disabled={downloadingAll}
                          className="gap-2 text-muted-foreground hover:text-foreground"
                        >
                          {downloadingAll ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Download className="h-4 w-4" />
                          )}
                          {t('caseDetail.downloadAll')}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Download all files as ZIP</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
                {/* Add or Remove Files for Ready cases */}
                {case_.status === 'Ready' && hasResults && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAddFilesDialogOpen(true)}
                          className="gap-2"
                        >
                          <FilePlus className="h-4 w-4" />
                          {t('caseDetail.addOrRemoveFiles')}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>{t('caseDetail.addOrRemoveFilesTooltip')}</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
                {/* Continue Analysis for Draft cases with files */}
                {case_.status === 'Draft' && files.length > 0 && (
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => navigate(`/app/cases/${case_.id}/upload`)}
                    className="gap-2"
                  >
                    <Upload className="h-4 w-4" />
                    {t('caseDetail.continueAnalysis')}
                  </Button>
                )}
                {/* Add Files for Draft cases with no files */}
                {case_.status === 'Draft' && files.length === 0 && (
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => navigate(`/app/cases/${case_.id}/upload`)}
                    className="gap-2"
                  >
                    <FilePlus className="h-4 w-4" />
                    {t('caseDetail.addFiles')}
                  </Button>
                )}
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {files.length === 0 ? <div className="text-center py-8 text-muted-foreground">
                <FileText className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p>{t('caseDetail.noFilesYet')}</p>
              </div> : <div className="columns-1 md:columns-2 gap-6">
                {visibleFiles.map((file, index) => {
                  const ext = file.file_name.split('.').pop()?.toLowerCase();
                  const isPdf = ext === 'pdf';
                  const isSpreadsheet = ['xlsx', 'xls', 'csv'].includes(ext || '');
                  const FileIcon = isPdf ? FileText : isSpreadsheet ? FileSpreadsheet : FileText;
                  const mergedSubs = getSubFilesFor(mergeConfig, file.file_name);
                  const isMerged = mergedSubs.length > 0;
                  return <div key={file.id} className="flex items-center justify-between p-2 rounded border mb-2 break-inside-avoid">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <span className="text-xs font-medium text-muted-foreground w-5 text-center flex-shrink-0">
                        {index + 1}
                      </span>
                      <FileIcon className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="text-sm truncate cursor-default">{file.file_name}</span>
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>{file.file_name}</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                      {isMerged && (
                        <TooltipProvider delayDuration={150}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="text-xs text-muted-foreground cursor-help hover:underline flex-shrink-0">
                                Merged
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-sm p-2">
                              <p className="text-xs font-medium mb-1.5">Merged files:</p>
                              <ul className="space-y-1">
                                {mergedSubs.map((sub, idx) => {
                                  const subRec = findSubFileRecord(sub);
                                  return (
                                    <li key={sub} className="flex items-center gap-2 text-xs">
                                      <span className="font-mono text-muted-foreground w-5 text-right flex-shrink-0">
                                        {idx + 1}.
                                      </span>
                                      <span className="break-all flex-1">{sub}</span>
                                      {subRec && canPreview(sub) && (
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-5 w-5 flex-shrink-0"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handlePreviewFile(subRec);
                                          }}
                                          title="Preview original file"
                                        >
                                          <Eye className="h-3 w-3" />
                                        </Button>
                                      )}
                                      {isSubMismatched(ownerAlerts, file.file_name, sub) && (
                                        <span className="text-[10px] text-destructive font-medium ml-1 flex-shrink-0">
                                          Account Name Mismatch
                                        </span>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {canPreview(file.file_name) && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handlePreviewFile(file)}
                          className="h-8 w-8"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDownloadFile(file)}
                        className="h-8 w-8"
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  })}
              </div>}
          </CardContent>
        </Card>

        {/* Review Files Banner - Only shown when status is 'Review' */}
        {case_.status === 'Review' && (
          <Alert className="border-accent bg-accent/5">
            <AlertCircle className="h-5 w-5 text-accent" />
            <AlertTitle className="text-lg font-semibold mb-2">Review Extracted Data</AlertTitle>
            <AlertDescription className="space-y-3">
              <p className="text-muted-foreground">
                CSV files have been successfully extracted from your PDFs. Please review and verify the data before proceeding with the final analysis.
              </p>
              <div className="flex items-center gap-3">
                <Button 
                  variant="hero" 
                  onClick={() => navigate(`/app/cases/${case_.id}/review`)}
                  className="gap-2"
                >
                  <FileText className="h-4 w-4" />
                  Go to Review Page
                </Button>
                <span className="text-sm text-muted-foreground">
                  {csvFileCount} file{csvFileCount !== 1 ? 's' : ''} ready for review
                </span>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {/* Status-specific Messages */}
        {(case_.status === 'Failed' || case_.status === 'Timeout') && (
          <>
            <CaseStatusMessage
              status={case_.status}
              onRetry={() => {
                const hasPrevious = !!(case_.previous_result_zip_url || case_.result_zip_url || hasSecureResultFile);
                if (hasPrevious) {
                  setRetryDialogOpen(true);
                } else {
                  navigate(`/app/cases/${case_.id}/upload`);
                }
              }}
              caseId={case_.id}
              caseName={case_.name}
            />
            <RetryAnalysisDialog
              open={retryDialogOpen}
              onOpenChange={setRetryDialogOpen}
              onRetryFromPreviousResults={() => {
                setRetryDialogOpen(false);
                navigate(`/app/cases/${case_.id}/upload?addFiles=true`);
              }}
              onRetryFromOriginalFiles={() => {
                setRetryDialogOpen(false);
                navigate(`/app/cases/${case_.id}/upload`);
              }}
            />
          </>
        )}

        {/* Results Placeholder */}
        <Card>
          <CardHeader>
            <CardTitle>{t('caseDetail.analysisResultsHeading')}</CardTitle>
          </CardHeader>
          <CardContent>
            {(case_.status === 'Ready' || (case_.status === 'Archived' && hasResults)) ? <div className="text-center py-8">
                <CheckCircle className="h-12 w-12 mx-auto mb-3 text-success" />
                <p className="font-medium mb-2">{t('caseDetail.analysisComplete')}</p>
                <p className="text-sm text-muted-foreground mb-4">
                  {t('caseDetail.resultsReadyForReview')}
                </p>
                <Button disabled={!hasResults} onClick={() => hasResults && navigate(`/app/cases/${case_.id}/results`)}>
                  {hasResults ? t('caseDetail.viewResults') : t('caseDetail.viewResultsComingSoon')}
                </Button>
              </div> : case_.status === 'Failed' || case_.status === 'Timeout' ? <div className="text-center py-8 text-muted-foreground">
                {(case_.previous_result_zip_url || hasSecureResultFile) ? (
                  <>
                    <p className="mb-4">{t('caseDetail.analysisIssueWithPrevious')}</p>
                    <Button onClick={() => navigate(`/app/cases/${case_.id}/results?previous=true`)}>
                      {t('caseDetail.viewLastResults')}
                    </Button>
                  </>
                ) : (
                  <p>{t('caseDetail.analysisIssue')}</p>
                )}
              </div> : <div className="text-center py-8 text-muted-foreground">
                <Clock className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p>{t('caseDetail.resultsAppearHere')}</p>
              </div>}
          </CardContent>
        </Card>

        {/* Timeline - Moved to bottom, dynamic height */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-5 w-5" />
              {t('caseDetail.timeline')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {events.length === 0 ? <div className="text-center py-8 text-muted-foreground">
                <Clock className="h-12 w-12 mx-auto mb-3 opacity-50" />
                <p>{t('caseDetail.noEventsYet')}</p>
              </div> : <div className="space-y-4">
                {events.map(event => <div key={event.id} className="flex items-start gap-3">
                    <div className="flex-shrink-0 mt-1">
                      {getEventIcon(event)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">
                        {getEventTitle(event)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(event.created_at).toLocaleString()}
                      </p>
                    </div>
                  </div>)}
              </div>}
          </CardContent>
        </Card>
      </div>
      
      <DeleteCaseModal 
        isOpen={isDeleteModalOpen} 
        onClose={() => setIsDeleteModalOpen(false)} 
        onConfirm={handleDeleteCase} 
        caseName={case_.name} 
      />

      {previewFile && (
        <FilePreviewModal
          isOpen={true}
          onClose={() => setPreviewFile(null)}
          fileName={previewFile.name}
          fileUrl={previewFile.url}
          onDownload={() => {
            const file = files.find(f => f.file_name === previewFile.name);
            if (file) handleDownloadFile(file);
          }}
        />
      )}

      {hasResults && (
        <AddFilesDialog
          open={addFilesDialogOpen}
          onClose={() => setAddFilesDialogOpen(false)}
          caseId={case_.id}
          caseName={case_.name}
          resultZipUrl={case_.result_zip_url || undefined}
        />
      )}
    </>;
}