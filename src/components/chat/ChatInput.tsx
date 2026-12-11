import {
  lazy,
  Suspense,
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
  type RefObject,
} from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useT } from "../../i18n";
import { useSettingsStore } from "../../store/settings";
import type { Attachment } from "../../types";
import type { Message } from "../../lib/ai/generator-types";
import {
  SLASH_COMMANDS,
  SlashCommandMenu,
  type SlashCommand,
} from "./chat-input/SlashCommandMenu";
import { AttachmentPreview } from "./chat-input/AttachmentPreview";
import { ChatInputToolbar } from "./chat-input/ChatInputToolbar";
import { isAcceptedFileMime, isImageMime } from "../../lib/utils/attachments";
import { deleteAttachment } from "../../lib/attachments/store";
import { useAttachmentIntake } from "./chat-input/useAttachmentIntake";
import type {
  ProjectImportCommitResult,
  StagedProjectImport,
} from "../../lib/utils/project-import";

const ProjectImportDialog = lazy(() =>
  import("./ProjectImportDialog").then((module) => ({
    default: module.ProjectImportDialog,
  })),
);
const NEEDS_MESSAGES = new Set(["fork", "compact", "continue", "retry"]);

const FILE_ACCEPT =
  "text/*,application/json,application/xml,application/javascript,application/xhtml+xml,application/x-yaml,application/sql,application/graphql,application/ld+json,application/x-sh,application/x-httpd-php,application/typescript,application/pdf,.txt,.md,.mdx,.json,.xml,.js,.jsx,.ts,.tsx,.yaml,.yml,.sql,.graphql,.gql,.sh,.php,.css,.scss,.html,.pdf";

interface ChatInputProps {
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  input: string;
  onChange: (value: string) => void;
  onSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void;
  onStop: () => void;
  isGenerating: boolean;
  isSubmitting?: boolean;
  /** Questionnaire overlays own the chat pane while this is true. */
  isQuestionnairePending?: boolean;
  projectSupportsGeneration?: boolean;
  /** Non-blocking warning for attachments that could not be rehydrated after
   * withdrawing a message. */
  attachmentRestoreWarning?: string;
  messages: Message[];
  attachments: Attachment[];
  onAttachmentsChange: (attachments: Attachment[]) => void;
  onImportProject: (
    project: StagedProjectImport,
    signal?: AbortSignal,
  ) => Promise<ProjectImportCommitResult> | ProjectImportCommitResult;
  hasExistingProject: boolean;
  onSlashCommand: (cmd: string) => void;
}

export function ChatInput({
  inputRef,
  input,
  onChange,
  onSubmit,
  onStop,
  isGenerating,
  isSubmitting = false,
  isQuestionnairePending = false,
  projectSupportsGeneration = true,
  attachmentRestoreWarning,
  messages,
  attachments,
  onAttachmentsChange,
  onImportProject,
  hasExistingProject,
  onSlashCommand,
}: ChatInputProps) {
  const t = useT();
  const imageCompressionEnabled = useSettingsStore(
    (state) => state.system.imageCompressionEnabled,
  );
  const [isHoveringStop, setIsHoveringStop] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const {
    intake: processFiles,
    busy: isProcessingImages,
    error: attachmentError,
  } = useAttachmentIntake({
    attachments,
    onAttachmentsChange,
    disabled: isQuestionnairePending || isSubmitting,
  });
  const [projectImportOpen, setProjectImportOpen] = useState(false);
  const localTextareaRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = inputRef ?? localTextareaRef;
  const questionnaireWasPendingRef = useRef(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const slashMenuRef = useRef<HTMLDivElement>(null);
  const dragCounterRef = useRef(0);
  useEffect(() => {
    if (questionnaireWasPendingRef.current && !isQuestionnairePending) {
      textareaRef.current?.focus();
    }
    questionnaireWasPendingRef.current = isQuestionnairePending;
  }, [isQuestionnairePending]);

  const slashMatch = /^\/(\S*)$/.exec(input);

  const hasMessages = messages.length > 0;
  const lastMsg = hasMessages ? messages[messages.length - 1] : null;
  const lastIsError =
    lastMsg?.role === "assistant" &&
    (lastMsg.isError ||
      // Backward-compat: legacy persisted error messages used a ⚠️ prefix.
      (typeof lastMsg.content === "string" &&
        lastMsg.content.startsWith("⚠️")));

  const filteredCmds = useMemo<SlashCommand[]>(() => {
    if (!slashMatch) return [];
    const q = slashMatch[1].toLowerCase();
    return SLASH_COMMANDS.filter((c) => {
      if (!c.startsWith(q)) return false;
      if (NEEDS_MESSAGES.has(c) && !hasMessages) return false;
      if (c === "retry") return lastIsError;
      if (c === "continue") return hasMessages && !lastIsError;
      return true;
    });
  }, [slashMatch?.[1], hasMessages, lastIsError]);
  const showSlashMenu = filteredCmds.length > 0 && !isGenerating;

  useEffect(() => {
    setSelectedIdx(0);
  }, [filteredCmds.length]);

  useEffect(() => {
    const menu = slashMenuRef.current;
    if (!menu) return;
    const item = menu.children[selectedIdx] as HTMLElement | undefined;
    item?.scrollIntoView({ block: "nearest" });
  }, [selectedIdx]);

  const autoResize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [textareaRef]);

  useEffect(() => {
    if (input) autoResize();
    else if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  }, [autoResize, input, textareaRef]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isQuestionnairePending) {
      e.preventDefault();
      return;
    }
    if (showSlashMenu) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => (i + 1) % filteredCmds.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx(
          (i) => (i - 1 + filteredCmds.length) % filteredCmds.length,
        );
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        onSlashCommand(filteredCmds[selectedIdx]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        onChange("");
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const form = e.currentTarget.closest("form");
      if (form) form.requestSubmit();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (isQuestionnairePending || isProcessingImages) {
      e.preventDefault();
      return;
    }
    const items = e.clipboardData.items;
    for (const item of items) {
      if (isImageMime(item.type)) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void processFiles([file]);
          return;
        }
      }
      const file = item.getAsFile();
      if (file && isAcceptedFileMime(item.type, file.name)) {
        e.preventDefault();
        void processFiles([file]);
        return;
      }
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isQuestionnairePending || isProcessingImages) return;
    const files = e.target.files;
    if (!files) return;
    void processFiles(Array.from(files));
    e.target.value = "";
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isQuestionnairePending || isProcessingImages) return;
    const files = e.target.files;
    if (!files) return;
    void processFiles(Array.from(files));
    e.target.value = "";
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isProcessingImages) return;
    dragCounterRef.current++;
    if (e.dataTransfer.types.includes("Files")) {
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isQuestionnairePending || isProcessingImages) return;
    dragCounterRef.current = 0;
    setIsDragOver(false);

    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;
    void processFiles(Array.from(files));
  };

  const removeAttachment = (index: number) => {
    if (isProcessingImages) return;
    const removed = attachments[index];
    if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
    if (removed?.id) void deleteAttachment(removed.id);
    onAttachmentsChange(attachments.filter((_, i) => i !== index));
  };

  const hasContent = input.trim() || attachments.length > 0;

  return (
    <div
      className={`p-2 bg-background shrink-0 transition-colors ${isDragOver ? "ring-2 ring-primary/50 ring-inset rounded-lg bg-primary/5" : ""}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <form
        onSubmit={(event) => {
          if (isQuestionnairePending || isProcessingImages || isSubmitting) {
            event.preventDefault();
            return;
          }
          onSubmit(event);
        }}
      >
        <AttachmentPreview
          attachments={attachments}
          onRemove={removeAttachment}
          disabled={isProcessingImages}
        />
        {isProcessingImages && imageCompressionEnabled && (
          <p
            className="mb-2 text-xs text-muted-foreground"
            role="status"
            aria-live="polite"
          >
            {t.chat.processingImages}
          </p>
        )}
        {attachmentError && (
          <p
            className="mb-2 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1 text-xs text-destructive"
            aria-live="polite"
          >
            {attachmentError}
          </p>
        )}
        {attachmentRestoreWarning && (
          <p
            className="mb-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-700 dark:text-amber-300"
            role="status"
            aria-live="polite"
          >
            {attachmentRestoreWarning}
          </p>
        )}
        <div className="relative">
          {showSlashMenu && (
            <SlashCommandMenu
              ref={slashMenuRef}
              commands={filteredCmds}
              selectedIdx={selectedIdx}
              onSelect={(cmd) => onSlashCommand(cmd)}
              onHoverIdx={setSelectedIdx}
            />
          )}

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleImageSelect}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept={FILE_ACCEPT}
            multiple
            className="hidden"
            onChange={handleFileSelect}
          />

          <div
            className={cn(
              "overflow-hidden rounded-lg border bg-background outline-none transition-[border-color,box-shadow,outline-color] focus-within:outline-solid focus-within:outline-1 focus-within:outline-offset-0 focus-within:ring-2 focus-within:ring-offset-0",
              "border-input focus-within:border-ring/60 focus-within:outline-ring/50 focus-within:ring-ring/15",
            )}
          >
            <Textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => {
                onChange(e.target.value);
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                isGenerating
                  ? t.chat.instructions.placeholder
                  : t.chat.placeholder
              }
              rows={2}
              disabled={isQuestionnairePending || isSubmitting}
              className="border-0 shadow-none focus-visible:ring-0 focus-visible:border-0 resize-none overflow-y-auto bg-transparent px-3 py-2 text-sm md:text-sm min-h-0 field-sizing-fixed"
              style={{ maxHeight: 200 }}
            />
            <ChatInputToolbar
              onPickImage={() => {
                if (!isProcessingImages) imageInputRef.current?.click();
              }}
              onPickFile={() => {
                if (!isProcessingImages) fileInputRef.current?.click();
              }}
              onUploadProject={() => {
                if (!isProcessingImages) setProjectImportOpen(true);
              }}
              isGenerating={isGenerating}
              isProcessingImages={isProcessingImages}
              isSubmitting={isSubmitting}
              hasContent={projectSupportsGeneration && Boolean(hasContent)}
              isHoveringStop={isHoveringStop}
              onHoveringStopChange={setIsHoveringStop}
              onStop={onStop}
            />
          </div>
        </div>
      </form>
      {projectImportOpen && (
        <Suspense fallback={null}>
          <ProjectImportDialog
            open
            hasExistingProject={hasExistingProject}
            isGenerating={isGenerating}
            onClose={() => setProjectImportOpen(false)}
            onImport={onImportProject}
          />
        </Suspense>
      )}
    </div>
  );
}
