import type { ReactElement, ReactNode } from "react";
import { Download } from "lucide-react";
import { useT } from "../../i18n";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "../ui/dropdown-menu";

export interface ProjectDownloadVersion {
  id: string;
  label: string;
  sourceDisabled?: boolean;
  sourceStatus?: string;
}

/** Both entry points share the same actions; history adds a version submenu. */
export function ProjectDownloadMenu({
  trigger,
  versions,
  onSource,
  align = "end",
  children,
}: {
  trigger: ReactElement;
  versions: ProjectDownloadVersion[];
  onSource: (id: string) => void;
  align?: "start" | "end";
  children?: ReactNode;
}) {
  const t = useT().projectDownload;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align={align}>
        {children}
        {versions.length > 1 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Download size={16} />
              {t.source}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {versions.map((version) => (
                <DropdownMenuItem
                  key={version.id}
                  disabled={version.sourceDisabled}
                  onSelect={() => onSource(version.id)}
                >
                  <span className="min-w-0 truncate">{version.label}</span>
                  {version.sourceStatus && (
                    <span className="ml-auto text-xs text-muted-foreground">
                      {version.sourceStatus}
                    </span>
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : (
          <DropdownMenuItem
            disabled={!versions[0] || versions[0].sourceDisabled}
            onSelect={() => onSource(versions[0].id)}
          >
            <Download size={16} />
            {t.source}
            {versions[0]?.sourceStatus && (
              <span className="ml-auto text-xs text-muted-foreground">
                {versions[0].sourceStatus}
              </span>
            )}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
