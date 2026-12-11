import { ArrowLeft, History, Play, Settings, ShieldCheck } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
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
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onLaunch?: () => void;
  sourceAction?: ReactNode;
  onOpenPermissionActivity: () => void;
  onOpenSnapshotHistory: () => void;
  permissionActivityCount: number;
  snapshotCount: number;
}

export function ChatHeader({
  isGenerating,
  onOpenSettings,
  onOpenLibrary,
  onLaunch,
  sourceAction,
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
    <header className="relative flex min-h-14 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-card px-3 py-2 sm:gap-x-4 sm:px-5">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenLibrary}
            aria-label={t.product.back}
            disabled={isGenerating}
            className="shrink-0"
          >
            <ArrowLeft size={18} aria-hidden="true" />
            <span className="hidden sm:inline">{t.sessions.title}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t.product.back}</TooltipContent>
      </Tooltip>
      <div className="min-w-0 flex-1">
        <h1
          data-surface-title
          tabIndex={-1}
          title={title}
          className="truncate text-sm font-semibold sm:text-base"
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
          {t.product[saveState]}
        </p>
      </div>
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
        {sourceAction}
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
        <Button
          size="sm"
          onClick={onLaunch}
          disabled={!onLaunch || isGenerating}
          aria-label={t.product.run}
          title={isGenerating ? t.product.stopFirst : t.product.run}
        >
          <Play aria-hidden="true" />
          <span className="hidden sm:inline">{t.product.run}</span>
        </Button>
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
    </header>
  );
}
