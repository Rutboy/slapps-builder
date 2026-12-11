import { useEffect, useRef } from "react";
import { ArrowLeft, Ellipsis, Pencil, RotateCw } from "lucide-react";
import { Button } from "./ui/button";
import { projectUsesStorage, StaticPreview } from "./code-viewer/StaticPreview";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { useT } from "../i18n";
import type { ProjectAssets, ProjectFiles } from "../types";

type AppPlayerProps = {
  projectId: string;
  title: string;
  files: ProjectFiles;
  assets: ProjectAssets;
  revision: number;
  onRestart: () => void;
  onBack: () => void;
  onEdit: () => void;
};

export function AppPlayer({
  projectId,
  title,
  files,
  assets,
  revision,
  onRestart,
  onBack,
  onEdit,
}: AppPlayerProps) {
  const t = useT();
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <main
      data-testid="app-player"
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-background"
    >
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b bg-card px-3 py-2 sm:px-5">
        <Button
          size="sm"
          variant="ghost"
          aria-label={t.product.back}
          onClick={onBack}
          title={t.product.back}
        >
          <ArrowLeft aria-hidden="true" />
          <span className="hidden sm:inline">{t.sessions.title}</span>
        </Button>
        <h1
          ref={titleRef}
          data-surface-title
          tabIndex={-1}
          title={title}
          className="min-w-0 flex-1 truncate text-sm font-semibold sm:text-base"
        >
          {title}
        </h1>
        {projectUsesStorage(files) ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t.product.restart}
            title={t.product.restart}
            onClick={onRestart}
          >
            <RotateCw aria-hidden="true" />
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t.product.moreActions}
                title={t.product.moreActions}
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="max-w-60 font-normal text-muted-foreground">
                {t.storage.noStorage}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onRestart}>
                <RotateCw aria-hidden="true" />
                {t.product.restart}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          size="sm"
          variant="outline"
          aria-label={t.product.edit}
          onClick={onEdit}
        >
          <Pencil aria-hidden="true" />
          {t.product.edit}
        </Button>
      </header>
      <StaticPreview
        app={projectId}
        files={files}
        assets={assets}
        revision={revision}
        onReload={onRestart}
      />
    </main>
  );
}
