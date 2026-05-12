import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { History, FileStack } from "lucide-react";

interface RetryAnalysisDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetryFromPreviousResults: () => void;
  onRetryFromOriginalFiles: () => void;
}

export default function RetryAnalysisDialog({
  open,
  onOpenChange,
  onRetryFromPreviousResults,
  onRetryFromOriginalFiles,
}: RetryAnalysisDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Choose how to retry the analysis</DialogTitle>
          <DialogDescription>
            This case already has processed results. Pick the path that fits the issue you ran into.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 pt-2">
          <button
            type="button"
            onClick={onRetryFromPreviousResults}
            className="group rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary hover:bg-accent/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-md bg-primary/10 p-2 text-primary">
                <History className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <div className="font-medium">Retry using the previous results</div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Re-runs the analysis from the previously processed data. Faster and consumes no additional pages.
                </p>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onRetryFromOriginalFiles}
            className="group rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary hover:bg-accent/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-md bg-primary/10 p-2 text-primary">
                <FileStack className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <div className="font-medium">Retry using the original files</div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Processes every uploaded file from scratch. Use this if the source documents themselves need to be re-parsed.
                </p>
              </div>
            </div>
          </button>
        </div>

        <div className="flex justify-end pt-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}