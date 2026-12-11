import { staticProjectError } from "./lib/static-profile";
import {
  captureConversationIdentity,
  isConversationIdentityCurrent,
} from "./lib/conversation/branches";
import { lazy, Suspense, useCallback, useEffect, useRef } from "react";
import { ExternalLink, Globe2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppLayout } from "./components/AppLayout";
import { ChatInterface } from "./components/ChatInterface";
import { AttachmentIntakeProvider } from "./components/chat/chat-input/AttachmentIntakeContext";
import { CommandPalette } from "./components/command-palette/CommandPalette";
import { useAppLayout } from "./hooks/useAppLayout";
import { useAppState } from "./hooks/useAppState";
import { useGenerator } from "./hooks/useGenerator";
import { useTheme } from "./hooks/useTheme";
import { useGlobalShortcuts } from "./hooks/useGlobalShortcuts";
import { useCommandPaletteActions } from "./hooks/useCommandPaletteActions";
import { useConversationStore } from "./store/conversation";
import { useT } from "./i18n";
import { type ProjectFileChangeGuard } from "./lib/utils/project-file-change";
import type { StagedProjectImport } from "./lib/utils/project-import";
import { commitImportedProject } from "./lib/utils/project-import-commit";
const CodeViewer = lazy(() =>
  import("./components/StaticCodeViewer").then(({ StaticCodeViewer }) => ({
    default: StaticCodeViewer,
  })),
);
const SettingsDialog = lazy(() =>
  import("./components/settings/SettingsDialog").then((module) => ({
    default: module.SettingsDialog,
  })),
);
export default function App() {
  const t = useT();
  const activeId = useConversationStore((s) => s.activeId);
  const hasHydrated = useConversationStore((s) => s._hasHydrated);
  const conversations = useConversationStore((s) => s.conversations);
  const createConversation = useConversationStore((s) => s.createConversation);
  const switchConversation = useConversationStore((s) => s.switchConversation);
  const setFilesForConversation = useConversationStore(
    (s) => s.setFilesForConversation,
  );
  const layout = useAppLayout();
  const isMobile = layout === "mobile";
  const isTablet = layout === "tablet";
  useTheme();

  const didInitConversation = useRef(false);
  useEffect(() => {
    if (!hasHydrated || didInitConversation.current) return;
    didInitConversation.current = true;
    if (!activeId || !conversations[activeId]) {
      const entries = Object.values(conversations);
      if (entries.length > 0) {
        const latest = entries.sort((a, b) => b.updatedAt - a.updatedAt)[0];
        switchConversation(latest.id);
      } else {
        createConversation();
      }
    }
  }, [
    hasHydrated,
    activeId,
    conversations,
    switchConversation,
    createConversation,
  ]);

  const {
    files,
    setFiles,
    currentFile,
    setCurrentFile,
    messages,
    setMessages,
    isGenerating,
    setIsGenerating,
    settings,
    hasConfiguredModelRuntime,
    isSettingsOpen,
    setIsSettingsOpen,
    handleSaveSettings,
    systemSettings,
    handleSaveSystemSettings,
    defaultPreviewView,
    previewRevision,
    reloadPreview,
    isProjectInitialized,
    projectIdentity,
  } = useAppState();

  const {
    generate,
    enqueueInstruction,
    stop,
    retry,
    continueTask,
    updateFiles,
    deleteFile,
    renameFile,
    moveFile,
    compressContext,
    withdrawLastUserMessage,
    invalidateGenerator,
    isThinkingStreaming,
  } = useGenerator({
    settings,
    setMessages,
    setFiles,
    setIsGenerating,
  });

  const handleCodeFileChange = useCallback(
    (
      conversationId: string,
      path: string,
      content: string,
      guard?: ProjectFileChangeGuard,
    ) => {
      const state = useConversationStore.getState();
      const conversation = state.conversations[conversationId];
      if (
        !conversation ||
        (projectIdentity &&
          !isConversationIdentityCurrent(projectIdentity, conversation)) ||
        (guard && conversation.files[path] !== guard.expectedContent)
      ) {
        return;
      }
      if (state.activeId === conversationId) {
        updateFiles(path, content);
        return;
      }
      setFilesForConversation(conversationId, (previous) => ({
        ...previous,
        [path]: content,
      }));
    },
    [setFilesForConversation, updateFiles, projectIdentity],
  );

  const handleImportProject = useCallback(
    async (project: StagedProjectImport, signal?: AbortSignal) => {
      if (!activeId)
        return { ok: false as const, error: "No active conversation." };
      if (isGenerating)
        return {
          ok: false as const,
          error: "Stop generation before importing a project.",
        };
      const identity = captureConversationIdentity(
        useConversationStore.getState().conversations[activeId],
      );
      const result = await commitImportedProject(project, {
        signal,
        isCurrent: () => {
          const state = useConversationStore.getState();
          return (
            state.activeId === activeId &&
            isConversationIdentityCurrent(
              identity,
              state.conversations[activeId],
            )
          );
        },
      });
      if (result.ok) invalidateGenerator();
      return result;
    },
    [activeId, invalidateGenerator, isGenerating],
  );

  useEffect(() => {
    reloadPreview();
  }, [activeId]);

  useGlobalShortcuts({
    newConversation: () => createConversation(),
    openSettings: () => setIsSettingsOpen(true),
    focusChatInput: () => {
      const el = document.querySelector<HTMLTextAreaElement>(
        "textarea[placeholder]",
      );
      el?.focus();
    },
    stopGenerating: () => stop(),
    isGenerating,
  });

  const paletteActions = useCommandPaletteActions({
    createConversation,
    openSettings: () => setIsSettingsOpen(true),
    isGenerating,
    stop,
    compressContext,
    messagesEmpty: messages.length === 0,
  });

  if (!hasHydrated) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-background">
        <p className="text-sm text-muted-foreground">{t.app.loading}</p>
      </div>
    );
  }

  const projectWorkspace = isProjectInitialized ? (
    <Suspense
      fallback={
        <div className="flex h-full w-full items-center justify-center bg-muted/30">
          <p className="text-sm text-muted-foreground">{t.app.loading}</p>
        </div>
      }
    >
      <CodeViewer
        key={
          projectIdentity
            ? `${projectIdentity.conversationId}:${projectIdentity.branchId}:${projectIdentity.checkoutEpoch}`
            : activeId
        }
        conversationId={activeId!}
        files={files}
        currentFile={currentFile}
        onFileSelect={setCurrentFile}
        onFileChange={handleCodeFileChange}
        onRenameFile={renameFile}
        onDeleteFile={deleteFile}
        onMoveFile={moveFile}
        defaultPreviewView={defaultPreviewView}
        previewRevision={previewRevision}
        onReloadPreview={reloadPreview}
        isGenerating={isGenerating}
      />
    </Suspense>
  ) : (
    <div className="flex h-full w-full min-w-0 items-center justify-center bg-muted/30">
      <div className="max-w-md px-6 text-center">
        <img
          className="mx-auto mb-6 size-16"
          src="/logo.svg"
          alt=""
          aria-hidden="true"
        />
        <h2 className="mb-2 text-xl font-semibold text-foreground">
          {t.app.startBuilding}
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {isTablet ? t.app.startBuildingDescTablet : t.app.startBuildingDesc}
        </p>
        <nav
          aria-label={t.app.resources}
          className="mx-auto mt-6 grid max-w-sm grid-cols-2 gap-2"
        >
          <Button
            asChild
            variant="outline"
            className="h-9 w-full gap-1.5 px-2 text-xs"
          >
            <a
              href="https://builder.u14.app/"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Globe2 size={16} aria-hidden="true" />
              <span>{t.app.officialWebsite}</span>
              <ExternalLink
                size={13}
                className="text-muted-foreground"
                aria-hidden="true"
              />
            </a>
          </Button>
          <Button
            asChild
            variant="outline"
            className="h-9 w-full gap-1.5 px-2 text-xs"
          >
            <a
              href="https://github.com/Rutboy/slapps-builder"
              target="_blank"
              rel="noopener noreferrer"
            >
              <svg
                viewBox="0 0 24 24"
                className="size-4"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M12 .297c-6.63 0-12 5.373-12 12c0 5.303 3.438 9.8 8.205 11.385c.6.113.82-.258.82-.577c0-.285-.01-1.04-.015-2.04c-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729c1.205.084 1.838 1.236 1.838 1.236c1.07 1.835 2.809 1.305 3.495.998c.108-.776.417-1.305.76-1.605c-2.665-.3-5.466-1.332-5.466-5.93c0-1.31.465-2.38 1.235-3.22c-.135-.303-.54-1.523.105-3.176c0 0 1.005-.322 3.3 1.23c.96-.267 1.98-.399 3-.405c1.02.006 2.04.138 3 .405c2.28-1.552 3.285-1.23 3.285-1.23c.645 1.653.24 2.873.12 3.176c.765.84 1.23 1.91 1.23 3.22c0 4.61-2.805 5.625-5.475 5.92c.42.36.81 1.096.81 2.22c0 1.606-.015 2.896-.015 3.286c0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
              </svg>
              <span>{t.app.openSourceProject}</span>
              <ExternalLink
                size={13}
                className="text-muted-foreground"
                aria-hidden="true"
              />
            </a>
          </Button>
        </nav>
      </div>
    </div>
  );

  const chatInterface = (
    <ChatInterface
      messages={messages}
      isGenerating={isGenerating}
      isThinkingStreaming={isThinkingStreaming}
      hasConfiguredModelRuntime={hasConfiguredModelRuntime}
      onGenerate={generate}
      onEnqueueInstruction={enqueueInstruction}
      onStop={stop}
      onOpenSettings={() => setIsSettingsOpen(true)}
      onSetFiles={(nextFiles) => setFiles(nextFiles)}
      onImportProject={handleImportProject}
      onReloadPreview={reloadPreview}
      isProjectInitialized={isProjectInitialized}
      projectSupportsGeneration={!staticProjectError(files)}
      showInlinePreview={isMobile}
      inlineWorkspace={projectWorkspace}
      onCompressContext={compressContext}
      onRetry={retry}
      onContinue={continueTask}
      onContextClear={invalidateGenerator}
      onProjectReset={invalidateGenerator}
      onWithdrawLastMessage={withdrawLastUserMessage}
    />
  );

  return (
    <AttachmentIntakeProvider>
      <AppLayout
        layout={layout}
        chat={chatInterface}
        workspace={projectWorkspace}
      />

      <CommandPalette actions={paletteActions} />

      {isSettingsOpen && (
        <Suspense fallback={null}>
          <SettingsDialog
            isOpen
            onClose={() => setIsSettingsOpen(false)}
            settings={settings}
            onSave={handleSaveSettings}
            systemSettings={systemSettings}
            onSaveSystem={handleSaveSystemSettings}
          />
        </Suspense>
      )}
    </AttachmentIntakeProvider>
  );
}
