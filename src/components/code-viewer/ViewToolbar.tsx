import {
  Eye,
  Code2,
  Monitor,
  Tablet,
  Smartphone,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { saveAs } from "file-saver";
import { useT } from "../../i18n";
import type { PreviewView, ProjectAssets, ProjectFiles } from "@/types";
import type { ReactNode } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { buildProjectZip } from "@/lib/project-assets/archive";
import { ProjectSourceDownload } from "./ProjectSourceDownload";

export type ViewMode = "preview" | "code";
export type DeviceSize = PreviewView;

interface ViewToolbarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  deviceSize: DeviceSize;
  onDeviceSizeChange: (size: DeviceSize) => void;
  files: ProjectFiles;
  assets?: ProjectAssets;
  previewEnabled?: boolean;
  onReloadPreview?: () => void;
  isGenerating?: boolean;
}

export async function downloadProjectAsZip(
  files: ProjectFiles,
  assets: ProjectAssets = {},
): Promise<void> {
  saveAs(await buildProjectZip(files, assets), "project.zip");
}

function ToolbarIconButton({
  label,
  selected = false,
  variant = "ghost",
  onClick,
  disabled = false,
  className,
  children,
}: {
  label: string;
  selected?: boolean;
  variant?: "ghost" | "outline";
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={selected ? "secondary" : variant}
          size="icon-sm"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={selected}
          className={className}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Device size controls for the live preview. */
export function PreviewDeviceSelector({
  value,
  onChange,
}: {
  value: DeviceSize;
  onChange: (size: DeviceSize) => void;
}) {
  const t = useT();
  const options = [
    { value: "desktop", icon: Monitor },
    { value: "tablet", icon: Tablet },
    { value: "mobile", icon: Smartphone },
  ] as const;
  return (
    <div
      role="group"
      aria-label={t.toolbar.deviceSize}
      className="inline-flex shrink-0 items-center gap-1 rounded-lg border bg-background/60 p-0.5"
    >
      {options.map((option) => (
        <ToolbarIconButton
          key={option.value}
          selected={value === option.value}
          onClick={() => onChange(option.value)}
          label={t.toolbar[option.value]}
          className={option.value}
        >
          <option.icon size={16} />
        </ToolbarIconButton>
      ))}
    </div>
  );
}

export function ViewToolbar({
  viewMode,
  onViewModeChange,
  deviceSize,
  onDeviceSizeChange,
  files,
  assets = {},
  previewEnabled = true,
  onReloadPreview,
  isGenerating = false,
}: ViewToolbarProps) {
  const t = useT();
  return (
    <div
      data-testid="view-toolbar"
      className="min-h-14 border-b bg-background px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 z-10"
    >
      <div className="flex items-center gap-1 p-0.5 rounded-lg border">
        {previewEnabled && (
          <Button
            variant={viewMode === "preview" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => onViewModeChange("preview")}
            className="gap-2"
          >
            <Eye size={16} />
            {t.toolbar.preview}
          </Button>
        )}
        <Button
          variant={viewMode === "code" ? "secondary" : "ghost"}
          size="sm"
          onClick={() => onViewModeChange("code")}
          className="gap-2"
        >
          <Code2 size={16} />
          {t.toolbar.code}
        </Button>
      </div>
      {viewMode === "preview" ? (
        <div className="ml-auto flex items-center gap-1">
          {onReloadPreview && (
            <ToolbarIconButton
              onClick={onReloadPreview}
              label={t.toolbar.reloadPreview}
            >
              <RefreshCw size={15} />
            </ToolbarIconButton>
          )}
          <PreviewDeviceSelector
            value={deviceSize}
            onChange={onDeviceSizeChange}
          />
        </div>
      ) : (
        <ProjectSourceDownload
          isGenerating={isGenerating}
          onDownloadSource={() => downloadProjectAsZip(files, assets)}
        />
      )}
    </div>
  );
}
