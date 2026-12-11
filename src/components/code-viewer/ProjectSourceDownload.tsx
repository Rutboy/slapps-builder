import { useState } from "react";
import { Download } from "lucide-react";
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
  disabled?: boolean;
  onDownloadSource: () => Promise<void>;
}

export function ProjectSourceDownload({
  isGenerating,
  disabled,
  onDownloadSource,
}: ProjectSourceDownloadProps) {
  const t = useT().projectDownload;
  const [sourceError, setSourceError] = useState("");
  const [exporting, setExporting] = useState(false);
  return (
    <>
      <ProjectDownloadMenu
        trigger={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t.download}
            title={t.download}
            disabled={isGenerating || disabled || exporting}
          >
            <Download size={16} />
          </Button>
        }
        versions={[{ id: "current", label: t.download }]}
        onSource={() => {
          setSourceError("");
          setExporting(true);
          void onDownloadSource()
            .catch(() => setSourceError(t.downloadFailed))
            .finally(() => setExporting(false));
        }}
      />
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
