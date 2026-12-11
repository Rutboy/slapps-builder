import { useT } from "../i18n";
import { useState } from "react";
import type { PreviewView, ProjectAssets, ProjectFiles } from "../types";
import type { ProjectFileChangeGuard } from "../lib/utils/project-file-change";

interface CodeViewerProps {
  conversationId: string;
  files: ProjectFiles;
  currentFile: string;
  onFileSelect: (path: string) => void;
  onFileChange: (
    conversationId: string,
    path: string,
    content: string,
    guard?: ProjectFileChangeGuard,
  ) => void;
  onRenameFile: (from: string, to: string) => void;
  onMoveFile: (path: string, folder: string) => void;
  onDeleteFile: (path: string) => void;
  defaultPreviewView?: PreviewView;
  previewRevision: number;
  onReloadPreview: () => void;
  isGenerating?: boolean;
}
import { useConversationStore } from "../store/conversation";
import { isStaticSource, staticProjectError } from "../lib/static-profile";
import {
  applyProjectFileMove,
  applyProjectFileRename,
} from "../hooks/useFileOperations";
import {
  hasSensitiveProjectFileContent,
  isSensitiveProjectPath,
} from "../lib/utils/project-file-policy";
import { FileExplorer } from "./code-viewer/FileExplorer";
import { ProjectAssetList } from "./code-viewer/ProjectAssetList";
import { StaticCodeEditor } from "./code-viewer/StaticCodeEditor";
import { StaticPreview } from "./code-viewer/StaticPreview";
import {
  ViewToolbar,
  type DeviceSize,
  type ViewMode,
} from "./code-viewer/ViewToolbar";

const emptyAssets: ProjectAssets = {};
const viewportWidths = { desktop: undefined, tablet: 768, mobile: 390 };

export function StaticCodeViewer({
  conversationId,
  files,
  currentFile,
  onFileSelect,
  onFileChange,
  onRenameFile,
  onMoveFile,
  onDeleteFile,
  defaultPreviewView,
  previewRevision,
  onReloadPreview,
  isGenerating,
}: CodeViewerProps) {
  const assets = useConversationStore(
    (state) => state.conversations[conversationId]?.assets ?? emptyAssets,
  );
  const t = useT();
  const unsupported = staticProjectError(files);
  const [selectedView, setView] = useState<ViewMode>("preview");
  const view = unsupported ? "code" : selectedView;
  const [size, setSize] = useState<DeviceSize>(defaultPreviewView ?? "desktop");
  const [fileError, setFileError] = useState<string>();
  const content = files[currentFile];
  const managedAsset = Object.values(assets).some(
    (asset) => asset.modulePath === currentFile,
  );
  const readOnly =
    Boolean(isGenerating) ||
    Boolean(unsupported) ||
    managedAsset ||
    isSensitiveProjectPath(currentFile) ||
    (content !== undefined && hasSensitiveProjectFileContent(content));

  function renameOrMove(from: string, to: string, move: boolean) {
    if (isGenerating || unsupported) return;
    const updated = move
      ? applyProjectFileMove(files, from, to)
      : applyProjectFileRename(files, from, to);
    const problem = updated.ok
      ? staticProjectError(updated.files)
      : updated.error;
    setFileError(problem);
    if (problem) return;
    if (move) onMoveFile(from, to);
    else onRenameFile(from, to);
  }

  return (
    <div className="editor flex h-full w-full flex-col bg-background">
      <ViewToolbar
        viewMode={view}
        onViewModeChange={setView}
        previewEnabled={!unsupported}
        deviceSize={size}
        onDeviceSizeChange={setSize}
        files={files}
        assets={assets}
        onReloadPreview={onReloadPreview}
        isGenerating={isGenerating}
      />
      {unsupported && (
        <p role="status" className="p-2 text-sm text-muted-foreground">
          {t.toolbar.unsupportedProject}
        </p>
      )}
      {view === "code" && fileError && (
        <p role="alert" className="p-2 text-sm text-destructive">
          {fileError}
        </p>
      )}
      <div
        className={
          view === "preview" ? "min-h-0 flex-1 overflow-auto" : "hidden"
        }
      >
        <div
          className="mx-auto flex h-full flex-col"
          style={{ maxWidth: viewportWidths[size] }}
        >
          {!unsupported && (
            <StaticPreview
              key={conversationId}
              app={conversationId}
              files={files}
              assets={assets}
              revision={previewRevision}
            />
          )}
        </div>
      </div>
      {view === "code" && (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="flex w-56 shrink-0 flex-col overflow-hidden border-r">
            <ProjectAssetList
              assets={assets}
              onRemove={
                isGenerating || unsupported
                  ? undefined
                  : (path) =>
                      useConversationStore
                        .getState()
                        .setAssetsForConversation(conversationId, (previous) =>
                          Object.fromEntries(
                            Object.entries(previous).filter(
                              ([assetPath]) => assetPath !== path,
                            ),
                          ),
                        )
              }
            />
            <FileExplorer
              files={files}
              currentFile={currentFile}
              onFileSelect={(path) => {
                setFileError(undefined);
                onFileSelect(path);
              }}
              onCreateFile={(path) => {
                if (isGenerating || unsupported || path in files) return;
                if (!isStaticSource(path)) {
                  setFileError(
                    `Unsupported file in the static profile: ${path}`,
                  );
                  return;
                }
                setFileError(undefined);
                onFileChange(
                  conversationId,
                  path,
                  path.endsWith(".json") ? "{}\n" : "",
                );
                onFileSelect(path);
              }}
              onCreateFolder={(path) => {
                if (
                  !isGenerating &&
                  !unsupported &&
                  isStaticSource(`${path}/_.txt`) &&
                  !(`${path}/` in files)
                )
                  onFileChange(conversationId, `${path}/`, "");
              }}
              onRenameFile={(from, to) => renameOrMove(from, to, false)}
              onDeleteFile={(path) => {
                if (isGenerating || unsupported) return;
                setFileError(
                  path === "index.html"
                    ? "The static profile requires a root index.html."
                    : undefined,
                );
                if (path !== "index.html") onDeleteFile(path);
              }}
              onMoveFile={(path, folder) => renameOrMove(path, folder, true)}
            />
          </div>
          {content !== undefined && (
            <StaticCodeEditor
              key={currentFile}
              path={currentFile}
              content={content}
              readOnly={readOnly}
              onChange={(next, expectedContent) => {
                onFileChange(conversationId, currentFile, next, {
                  expectedContent,
                });
                return (
                  useConversationStore.getState().conversations[conversationId]
                    ?.files[currentFile] === next
                );
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
