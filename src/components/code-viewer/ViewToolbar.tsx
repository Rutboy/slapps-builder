import {
  Eye,
  Code2,
  Monitor,
  Tablet,
  Smartphone,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "../../i18n";
import type { PreviewView } from "@/types";
import type { ReactNode } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type ViewMode = "preview" | "code";
export type DeviceSize = PreviewView;

interface ViewToolbarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  deviceSize: DeviceSize;
  onDeviceSizeChange: (size: DeviceSize) => void;
  previewEnabled?: boolean;
  onReloadPreview?: () => void;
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
  onReload,
}: {
  value: DeviceSize;
  onChange: (size: DeviceSize) => void;
  onReload?: () => void;
}) {
  const t = useT();
  const options = [
    { value: "desktop", icon: Monitor },
    { value: "tablet", icon: Tablet },
    { value: "mobile", icon: Smartphone },
  ] as const;
  const CurrentDevice =
    options.find((option) => option.value === value)?.icon ?? Monitor;
  return (
    <>
      <div
        role="group"
        aria-label={t.toolbar.deviceSize}
        className="hidden shrink-0 items-center gap-1 rounded-lg border bg-background/60 p-0.5 sm:inline-flex"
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
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="outline"
            aria-label={t.toolbar.deviceSize}
            className="size-11 shadow-none sm:hidden"
          >
            <CurrentDevice aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(next) => onChange(next as DeviceSize)}
          >
            {options.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                <option.icon aria-hidden="true" />
                {t.toolbar[option.value]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {onReload && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onReload}>
                <RefreshCw aria-hidden="true" />
                {t.toolbar.reloadPreview}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

export function ViewToolbar({
  viewMode,
  onViewModeChange,
  deviceSize,
  onDeviceSizeChange,
  previewEnabled = true,
  onReloadPreview,
}: ViewToolbarProps) {
  const t = useT();
  return (
    <div
      data-testid="view-toolbar"
      className="z-10 flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-1 border-b bg-card px-2 py-0.5 sm:gap-2 sm:px-4 sm:py-1.5"
    >
      <div className="flex items-center gap-1 p-0.5 rounded-lg border">
        {previewEnabled && (
          <Button
            variant={viewMode === "preview" ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={viewMode === "preview"}
            onClick={() => onViewModeChange("preview")}
            className="gap-2 max-sm:min-h-11"
          >
            <Eye size={16} />
            {t.toolbar.preview}
          </Button>
        )}
        <Button
          variant={viewMode === "code" ? "secondary" : "ghost"}
          size="sm"
          aria-pressed={viewMode === "code"}
          onClick={() => onViewModeChange("code")}
          className="gap-2 max-sm:min-h-11"
        >
          <Code2 size={16} />
          {t.toolbar.code}
        </Button>
      </div>
      {viewMode === "preview" && (
        <div className="ml-auto flex items-center gap-1">
          {onReloadPreview && (
            <ToolbarIconButton
              onClick={onReloadPreview}
              label={t.toolbar.reloadPreview}
              className="hidden sm:inline-flex"
            >
              <RefreshCw size={15} />
            </ToolbarIconButton>
          )}
          <PreviewDeviceSelector
            value={deviceSize}
            onChange={onDeviceSizeChange}
            onReload={onReloadPreview}
          />
        </div>
      )}
    </div>
  );
}
