import { ArrowLeft, History, Play, Settings, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { ProjectSourceDownload } from "../code-viewer/ProjectSourceDownload";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  useConversationStore,
  DEFAULT_TITLE,
  flushConversationPersistence,
} from "../../store/conversation";
import { useT } from "../../i18n";

interface ChatHeaderProps {
  isGenerating: boolean;
  compact?: boolean;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onLaunch?: () => void;
  onDownloadSource?: () => Promise<void>;
  onOpenPermissionActivity: () => void;
  onOpenSnapshotHistory: () => void;
  permissionActivityCount: number;
  snapshotCount: number;
}

export function ChatHeader({
  isGenerating,
  compact,
  onOpenSettings,
  onOpenLibrary,
  onLaunch,
  onDownloadSource,
  onOpenPermissionActivity,
  onOpenSnapshotHistory,
  permissionActivityCount,
  snapshotCount,
}: ChatHeaderProps) {
  const t = useT();
  const project = useConversationStore((s) =>
    s.activeId ? s.conversations[s.activeId] : undefined,
  );
  const rawTitle = project?.title;
  const title =
    !rawTitle || rawTitle === DEFAULT_TITLE ? t.chat.newApp : rawTitle;
  const [save, setSave] = useState<{
    project: typeof project;
    state: "saved" | "saveError";
  }>();
  const saveState = save?.project === project && save ? save.state : "saving";

  useEffect(() => {
    let active = true;
    void flushConversationPersistence().then(
      () => {
        if (active) setSave({ project, state: "saved" });
      },
      () => {
        if (active) setSave({ project, state: "saveError" });
      },
    );
    return () => {
      active = false;
    };
  }, [project]);

  return (
    <header
      className={cn(
        "relative flex min-h-14 shrink-0 items-center border-b bg-card",
        compact ? "gap-1 px-2 py-1" : "flex-wrap gap-x-4 gap-y-1 px-5 py-2",
      )}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenLibrary}
            aria-label={t.product.back}
            disabled={isGenerating}
            className={compact ? "size-11 px-0" : undefined}
          >
            <ArrowLeft size={18} aria-hidden="true" />
            {!compact && t.sessions.title}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t.product.back}</TooltipContent>
      </Tooltip>
      <div className="min-w-0 flex-1">
        <h1
          data-surface-title
          tabIndex={-1}
          title={title}
          className={cn(
            "text-sm font-semibold",
            compact
              ? "line-clamp-2 break-words leading-4"
              : "truncate sm:text-base",
          )}
        >
          {title}
        </h1>
        <p
          role="status"
          className={
            saveState === "saveError"
              ? "text-xs text-destructive"
              : "truncate text-xs text-muted-foreground"
          }
          title={t.product[saveState]}
        >
          {compact && saveState === "saved"
            ? t.product.savedShort
            : t.product[saveState]}
        </p>
      </div>
      {!compact && (
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onOpenPermissionActivity}
                  disabled={permissionActivityCount === 0}
                  aria-label={t.permissionActivity.open}
                  className="h-8 w-8 shrink-0 disabled:text-muted-foreground"
                >
                  <ShieldCheck size={18} aria-hidden="true" />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>{t.permissionActivity.open}</TooltipContent>
          </Tooltip>
          <ProjectSourceDownload
            isGenerating={isGenerating}
            onDownloadSource={onDownloadSource}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onOpenSnapshotHistory}
                  disabled={snapshotCount === 0}
                  aria-label={t.snapshots.open}
                  className="h-8 w-8 shrink-0"
                >
                  <History size={18} aria-hidden="true" />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>{t.snapshots.open}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                data-settings-focus-fallback="true"
                onClick={onOpenSettings}
                aria-label={t.header.settings}
                className="h-8 w-8 shrink-0"
              >
                <Settings size={18} aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t.header.settings}</TooltipContent>
          </Tooltip>
        </div>
      )}
      <Button
        size="sm"
        className={compact ? "min-h-11 gap-1 px-2" : undefined}
        onClick={onLaunch}
        disabled={!onLaunch || isGenerating}
        aria-label={t.product.run}
        title={isGenerating ? t.product.stopFirst : t.product.run}
      >
        <Play aria-hidden="true" />
        {compact ? t.product.runShort : t.product.run}
      </Button>
      {compact && (
        <ProjectSourceDownload
          isGenerating={isGenerating}
          onDownloadSource={onDownloadSource}
          otherActions={
            <>
              <DropdownMenuItem
                onSelect={onOpenSnapshotHistory}
                disabled={snapshotCount === 0}
              >
                <History aria-hidden="true" />
                {t.snapshots.open}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={onOpenPermissionActivity}
                disabled={permissionActivityCount === 0}
              >
                <ShieldCheck aria-hidden="true" />
                {t.permissionActivity.open}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onOpenSettings}>
                <Settings aria-hidden="true" />
                {t.header.settings}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          }
        />
      )}
    </header>
  );
}
