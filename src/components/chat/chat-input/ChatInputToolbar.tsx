import {
  Cpu,
  FileText,
  FolderUp,
  Image,
  Paperclip,
  SendHorizonal,
  Square,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { TooltipIconButton } from "@/components/ui/tooltip-icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ReactNode } from "react";
import { useT } from "../../../i18n";

interface ChatInputToolbarProps {
  onPickImage: () => void;
  onPickFile: () => void;
  onUploadProject?: () => void;
  leadingAction?: ReactNode;
  onConfigureModel?: () => void;
  submitLabel?: string;
  compactSubmitLabel?: string;
  isGenerating: boolean;
  isProcessingImages?: boolean;
  isSubmitting?: boolean;
  hasContent: boolean;
  onStop: () => void;
}

export function ChatInputToolbar({
  onPickImage,
  onPickFile,
  onUploadProject,
  isGenerating,
  isProcessingImages = false,
  isSubmitting = false,
  hasContent,
  leadingAction,
  onConfigureModel,
  submitLabel,
  compactSubmitLabel,
  onStop,
}: ChatInputToolbarProps) {
  const t = useT();
  const canSend = hasContent && !isProcessingImages && !isSubmitting;

  return (
    <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border/60 px-2 py-1.5">
      <div className="flex min-w-0 items-center gap-0.5">
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex shrink-0">
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7 text-muted-foreground hover:text-foreground"
                    aria-label={t.chat.attachment}
                    disabled={isProcessingImages}
                  >
                    <Paperclip size={16} />
                  </Button>
                </DropdownMenuTrigger>
              </span>
            </TooltipTrigger>
            <TooltipContent>{t.chat.attachment}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent side="top" align="start" className="min-w-36">
            <DropdownMenuItem onSelect={onPickImage}>
              <Image size={14} />
              {t.chat.uploadImage}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onPickFile}>
              <FileText size={14} />
              {t.chat.uploadFile}
            </DropdownMenuItem>
            {onUploadProject && (
              <DropdownMenuItem
                disabled={isGenerating || isProcessingImages}
                onSelect={onUploadProject}
              >
                <FolderUp size={14} />
                {t.chat.uploadProject}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {leadingAction}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {isGenerating && (
          <TooltipIconButton
            label={t.chat.stopGeneration}
            type="button"
            size="icon"
            onClick={onStop}
            variant="secondary"
            className="size-8"
          >
            <Square size={12} className="size-3" fill="currentColor" />
          </TooltipIconButton>
        )}
        {onConfigureModel ? (
          <Button
            type="button"
            size="sm"
            className="max-sm:min-h-11"
            onClick={onConfigureModel}
          >
            <Cpu aria-hidden="true" />
            {t.product.configureModel}
          </Button>
        ) : submitLabel ? (
          <Button
            size="sm"
            type="submit"
            aria-label={submitLabel}
            disabled={!canSend}
            className="max-sm:min-h-11"
          >
            {compactSubmitLabel ? (
              <>
                <span className="sm:hidden">{compactSubmitLabel}</span>
                <span className="hidden sm:inline">{submitLabel}</span>
              </>
            ) : (
              submitLabel
            )}
            <SendHorizonal aria-hidden="true" />
          </Button>
        ) : (
          (!isGenerating || canSend) && (
            <TooltipIconButton
              label={t.chat.send}
              type="submit"
              size="icon"
              disabled={!canSend}
              className="size-8"
            >
              <SendHorizonal size={16} />
            </TooltipIconButton>
          )
        )}
      </div>
    </div>
  );
}
