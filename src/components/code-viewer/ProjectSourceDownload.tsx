import { useState } from "react";
import { Download } from "lucide-react";
import { useT } from "../../i18n";
import { Button } from "../ui/button";
import { ProjectDownloadMenu } from "./ProjectDownloadMenu";

interface ProjectSourceDownloadProps {
  isGenerating: boolean;
  onDownloadSource: () => Promise<void>;
}

export function ProjectSourceDownload({
  isGenerating,
  onDownloadSource,
}: ProjectSourceDownloadProps) {
  const t = useT().projectDownload;
  const [sourceError, setSourceError] = useState("");
  return (
    <>
      <ProjectDownloadMenu
        trigger={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t.download}
            disabled={isGenerating}
          >
            <Download size={16} />
          </Button>
        }
        versions={[{ id: "current", label: t.download }]}
        onSource={() => {
          setSourceError("");
          void onDownloadSource().catch((reason: unknown) => {
            setSourceError(
              `${t.downloadFailed}: ${reason instanceof Error ? reason.message : String(reason)}`,
            );
          });
        }}
      />
      {sourceError && (
        <p role="alert" className="text-xs text-destructive">
          {sourceError}
        </p>
      )}
    </>
  );
}
