import {
  FileText,
  FolderUp,
  Image,
  Loader2,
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
import { useT } from "../../../i18n";

interface ChatInputToolbarProps {
  onPickImage: () => void;
  onPickFile: () => void;
  onUploadProject: () => void;
  isGenerating: boolean;
  isProcessingImages?: boolean;
  isSubmitting?: boolean;
  hasContent: boolean;
  isHoveringStop: boolean;
  onHoveringStopChange: (v: boolean) => void;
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
  isHoveringStop,
  onHoveringStopChange,
  onStop,
}: ChatInputToolbarProps) {
  const t = useT();
  const canSend = hasContent && !isProcessingImages && !isSubmitting;

  return (
    <div className="flex items-center justify-between gap-1 px-1.5 py-1 border-t border-border/40">
      <div className="flex items-center gap-0.5">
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
            <DropdownMenuItem
              disabled={isGenerating || isProcessingImages}
              onSelect={onUploadProject}
            >
              <FolderUp size={14} />
              {t.chat.uploadProject}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex items-center gap-1">
        {isGenerating && !canSend ? (
          <TooltipIconButton
            label={t.chat.stopGeneration}
            type="button"
            size="icon"
            onClick={onStop}
            variant={isHoveringStop ? "destructive" : "secondary"}
            className="relative size-7 rounded-full transition-[opacity,transform,color,background-color,border-color] duration-200"
            onMouseEnter={() => onHoveringStopChange(true)}
            onMouseLeave={() => onHoveringStopChange(false)}
          >
            <span
              className={`absolute inset-0 flex items-center justify-center transition-[opacity,transform,color,background-color,border-color] duration-200 ${isHoveringStop ? "opacity-0 scale-50" : "opacity-100 scale-100"}`}
            >
              <Loader2 size={16} className="animate-spin" />
            </span>
            <span
              className={`absolute inset-0 flex items-center justify-center transition-[opacity,transform,color,background-color,border-color] duration-200 ${isHoveringStop ? "opacity-100 scale-100" : "opacity-0 scale-50"}`}
            >
              <Square size={10} className="size-[10px]" fill="currentColor" />
            </span>
          </TooltipIconButton>
        ) : (
          <TooltipIconButton
            label={t.chat.send}
            type="submit"
            size="icon"
            disabled={!canSend}
            className="size-7"
          >
            <SendHorizonal size={16} />
          </TooltipIconButton>
        )}
      </div>
    </div>
  );
}
