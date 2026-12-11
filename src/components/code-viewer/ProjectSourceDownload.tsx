import { useState, type ReactNode } from "react";
import { Download, Ellipsis } from "lucide-react";
import { useT } from "../../i18n";
import { Button } from "../ui/button";
import { ProjectDownloadMenu } from "./ProjectDownloadMenu";
import { saveAs } from "file-saver";
import { buildProjectZip } from "@/lib/project-assets/archive";
import type { ProjectAssets, ProjectFiles } from "@/types";

export async function downloadProjectAsZip(
  files: ProjectFiles,
  assets: ProjectAssets = {},
): Promise<void> {
  saveAs(await buildProjectZip(files, assets), "project.zip");
}

interface ProjectSourceDownloadProps {
  isGenerating: boolean;
  onDownloadSource?: () => Promise<void>;
  otherActions?: ReactNode;
}

export function ProjectSourceDownload({
  isGenerating,
  onDownloadSource,
  otherActions,
}: ProjectSourceDownloadProps) {
  const { product, projectDownload: t } = useT();
  const [sourceError, setSourceError] = useState("");
  const [exporting, setExporting] = useState(false);
  const sourceDisabled = isGenerating || !onDownloadSource || exporting;
  const menuLabel = otherActions ? product.moreActions : t.download;
  return (
    <>
      <ProjectDownloadMenu
        trigger={
          <Button
            size={otherActions ? "icon" : "icon-sm"}
            variant="ghost"
            className={otherActions ? "size-11" : undefined}
            aria-label={menuLabel}
            title={menuLabel}
            data-settings-focus-fallback={otherActions ? "true" : undefined}
            disabled={!otherActions && sourceDisabled}
          >
            {otherActions ? (
              <Ellipsis aria-hidden="true" />
            ) : (
              <Download aria-hidden="true" size={16} />
            )}
          </Button>
        }
        versions={[{ id: "current", label: t.download, sourceDisabled }]}
        onSource={() => {
          if (!onDownloadSource || sourceDisabled) return;
          setSourceError("");
          setExporting(true);
          void onDownloadSource()
            .catch(() => setSourceError(t.downloadFailed))
            .finally(() => setExporting(false));
        }}
      >
        {otherActions}
      </ProjectDownloadMenu>
      {sourceError && (
        <p
          role="alert"
          className="absolute inset-x-0 top-full z-10 border-b bg-card px-4 py-2 text-xs text-destructive"
        >
          {sourceError}
        </p>
      )}
    </>
  );
}
