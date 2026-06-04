import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import HTMLViewer from "./HTMLViewer";

interface FileSankeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileName: string;
  htmlContent: string;
  timelineHtml?: string | null;
  onDownload: () => void;
  onDownloadTimeline?: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
  currentIndex: number;
  totalCount: number;
}

export default function FileSankeyModal({
  isOpen,
  onClose,
  fileName,
  htmlContent,
  timelineHtml,
  onDownload,
  onDownloadTimeline,
  onNext,
  onPrevious,
  currentIndex,
  totalCount,
}: FileSankeyModalProps) {
  const hasNext = currentIndex < totalCount - 1;
  const hasPrevious = currentIndex > 0;
  const hasSankey = !!htmlContent;
  const hasTimeline = !!timelineHtml;

  const [activeTab, setActiveTab] = useState<"sankey" | "timeline">(
    hasSankey ? "sankey" : "timeline",
  );

  // If the current tab has no content for the newly-viewed file, fall back.
  useEffect(() => {
    if (activeTab === "sankey" && !hasSankey && hasTimeline) {
      setActiveTab("timeline");
    } else if (activeTab === "timeline" && !hasTimeline && hasSankey) {
      setActiveTab("sankey");
    }
  }, [hasSankey, hasTimeline, activeTab]);

  // Handle keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' && hasPrevious && onPrevious) {
      onPrevious();
    } else if (e.key === 'ArrowRight' && hasNext && onNext) {
      onNext();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  const handleDownload = () => {
    if (activeTab === "timeline" && onDownloadTimeline) {
      onDownloadTimeline();
    } else {
      onDownload();
    }
  };
  const downloadDisabled =
    activeTab === "sankey" ? !hasSankey : !hasTimeline || !onDownloadTimeline;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent 
        className="max-w-[95vw] w-[95vw] h-[90vh] flex flex-col p-0 gap-0"
        onKeyDown={handleKeyDown}
      >
        {/* Tabbed body */}
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as "sankey" | "timeline")}
          className="flex-1 min-h-0 flex flex-col"
        >
          <DialogHeader className="flex flex-row items-center justify-between p-4 border-b bg-muted/30 shrink-0 gap-3">
            <DialogTitle className="sr-only">Graphs - {fileName}</DialogTitle>
            <div className="flex items-center gap-4 min-w-0">
              <TabsList>
                <TabsTrigger value="sankey" disabled={!hasSankey}>
                  Sankey Graph
                </TabsTrigger>
                <TabsTrigger value="timeline" disabled={!hasTimeline}>
                  Cr/Dr Timeline Graph
                </TabsTrigger>
              </TabsList>
              {totalCount > 1 && (
                <span className="text-sm text-muted-foreground whitespace-nowrap">
                  {currentIndex + 1} of {totalCount}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownload}
                disabled={downloadDisabled}
                className="gap-2"
              >
                <Download className="h-4 w-4" />
                Download
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="h-8 w-8"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </DialogHeader>

          <TabsContent value="sankey" className="flex-1 min-h-0 mt-0">
            {hasSankey ? (
              <HTMLViewer
                htmlContent={htmlContent}
                title={`Sankey - ${fileName}`}
                className="h-full"
              />
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                No Sankey graph available for this file.
              </div>
            )}
          </TabsContent>

          <TabsContent value="timeline" className="flex-1 min-h-0 mt-0">
            {hasTimeline ? (
              <HTMLViewer
                htmlContent={timelineHtml!}
                title={`Cr/Dr Timeline - ${fileName}`}
                className="h-full"
              />
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                No Cr/Dr timeline graph available for this file.
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* Navigation Footer */}
        {totalCount > 1 && (
          <div className="flex items-center justify-between p-4 border-t bg-muted/30 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={onPrevious}
              disabled={!hasPrevious}
              className="gap-2"
            >
              <ChevronLeft className="h-4 w-4" />
              Previous
            </Button>
            <span className="text-sm text-muted-foreground">
              Use ← → arrow keys to navigate
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={onNext}
              disabled={!hasNext}
              className="gap-2"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
