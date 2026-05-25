import { FileText, Upload, ExternalLink, MoreVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import StatusBadge from "./StatusBadge";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getCaseFiles, updateCaseStatus, restoreCaseStatus } from "@/api/cases";
import type { CaseRecord } from "@/api/cases";
import { toast } from "@/hooks/use-toast";

interface CaseListViewProps {
  cases: CaseRecord[];
}

export default function CaseListView({ cases }: CaseListViewProps) {
  const navigate = useNavigate();
  const { t } = useTranslation();

  const formatTimeAgo = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInHours = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60));
    
    if (diffInHours < 1) return t('dashboard.justNow');
    if (diffInHours < 24) return `${diffInHours}h ago`;
    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays < 7) return `${diffInDays}d ago`;
    return date.toLocaleDateString();
  };

  // Hook to get file counts for all cases
  const useFileCounts = (caseIds: string[]) => {
    return useQuery({
      queryKey: ['case-file-counts', caseIds],
      queryFn: async () => {
        const fileCounts: Record<string, number> = {};
        
        await Promise.all(
          caseIds.map(async (caseId) => {
            try {
              const files = await getCaseFiles(caseId);
              fileCounts[caseId] = files.length;
            } catch (error) {
              console.error(`Error fetching files for case ${caseId}:`, error);
              fileCounts[caseId] = 0;
            }
          })
        );
        
        return fileCounts;
      },
      enabled: caseIds.length > 0,
    });
  };

  const { data: fileCounts = {} } = useFileCounts(cases.map(c => c.id));

  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('cases.case')}</TableHead>
            <TableHead>{t('cases.status')}</TableHead>
            <TableHead>{t('cases.tags')}</TableHead>
            <TableHead>{t('cases.files')}</TableHead>
            <TableHead>{t('cases.updated')}</TableHead>
            <TableHead>{t('cases.actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cases.map((caseItem) => (
            <TableRow
              key={caseItem.id}
              className="cursor-pointer hover:bg-muted/50"
              onClick={() => navigate(`/app/cases/${caseItem.id}`)}
            >
              <TableCell>
                <div className="flex items-center gap-3">
                  <span
                    className="inline-block h-3 w-3 rounded-full"
                    style={{ backgroundColor: caseItem.color_hex }}
                    aria-hidden
                  />
                  <span className="font-medium">{caseItem.name}</span>
                </div>
              </TableCell>
              <TableCell>
                <StatusBadge status={caseItem.status} />
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap gap-1">
                  {caseItem.tags?.slice(0, 2).map((tag) => (
                    <span
                      key={tag}
                      className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground"
                    >
                      {tag}
                    </span>
                  ))}
                  {caseItem.tags?.length > 2 && (
                    <span className="text-xs text-muted-foreground">
                      +{caseItem.tags.length - 2}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-1">
                  <FileText className="h-4 w-4" />
                  <span>{fileCounts[caseItem.id] || 0} {t('cases.files').toLowerCase()}</span>
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {formatTimeAgo(caseItem.updated_at)}
              </TableCell>
              <TableCell>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/app/cases/${caseItem.id}`);
                    }}
                    className="h-8 w-8 p-0"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {caseItem.status === 'Archived' ? (
                        <DropdownMenuItem
                          onClick={async (e) => {
                            e.stopPropagation();
                            try {
                              await restoreCaseStatus(caseItem.id);
                              toast({
                                title: t('cases.caseUnarchived'),
                                description: t('cases.caseUnarchivedDesc'),
                              });
                              window.location.reload();
                            } catch (error) {
                              toast({
                                title: t('errors.error'),
                                description: t('cases.unarchiveError'),
                                variant: "destructive",
                              });
                            }
                          }}
                        >
                          {t('cases.unarchive')}
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          onClick={async (e) => {
                            e.stopPropagation();
                            try {
                              await updateCaseStatus(caseItem.id, 'Archived');
                              toast({
                                title: t('cases.caseArchived'),
                                description: t('cases.caseArchivedDesc'),
                              });
                              window.location.reload();
                            } catch (error) {
                              toast({
                                title: t('errors.error'),
                                description: t('cases.archiveError'),
                                variant: "destructive",
                              });
                            }
                          }}
                        >
                          {t('cases.archive')}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
