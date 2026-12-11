import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useResolvedLocale, useT } from "./i18n";
import { AppHome } from "./components/AppHome";
import { ChatInterface } from "./components/ChatInterface";
import { downloadProjectAsZip } from "./components/code-viewer/ProjectSourceDownload";
import { AttachmentIntakeProvider } from "./components/chat/chat-input/AttachmentIntakeContext";
import { releaseStoredAttachments } from "./components/chat/chat-input/useAttachmentIntake";
import { CommandPalette } from "./components/command-palette/CommandPalette";
import { useAppLayout } from "./hooks/useAppLayout";
import { useAppState } from "./hooks/useAppState";
import { useGenerator } from "./hooks/useGenerator";
import { useTheme } from "./hooks/useTheme";
import { useGlobalShortcuts } from "./hooks/useGlobalShortcuts";
import { useCommandPaletteActions } from "./hooks/useCommandPaletteActions";
import { DEFAULT_TITLE, useConversationStore } from "./store/conversation";
import { staticProjectError } from "./lib/static-profile";
import {
  captureConversationIdentity,
  isConversationIdentityCurrent,
} from "./lib/conversation/branches";
import { commitImportedProject } from "./lib/utils/project-import-commit";
import type { StagedProjectImport } from "./lib/utils/project-import";
import type { ProjectFileChangeGuard } from "./lib/utils/project-file-change";
import type { Attachment, ProjectAssets } from "./types";
import type { ViewMode } from "./components/code-viewer/ViewToolbar";

const CodeViewer = lazy(() =>
  import("./components/StaticCodeViewer").then(({ StaticCodeViewer }) => ({
    default: StaticCodeViewer,
  })),
);
const AppPlayer = lazy(() =>
  import("./components/AppPlayer").then(({ AppPlayer }) => ({
    default: AppPlayer,
  })),
);
const SettingsDialog = lazy(() =>
  import("./components/settings/SettingsDialog").then(({ SettingsDialog }) => ({
    default: SettingsDialog,
  })),
);
const ProjectImportDialog = lazy(() =>
  import("./components/chat/ProjectImportDialog").then(
    ({ ProjectImportDialog }) => ({
      default: ProjectImportDialog,
    }),
  ),
);

type Surface = "library" | "editor" | "player";
const EMPTY_ASSETS: ProjectAssets = {};

export default function App() {
  const t = useT();
  const locale = useResolvedLocale();
  const hasHydrated = useConversationStore((s) => s._hasHydrated);
  const project = useConversationStore((s) =>
    s.activeId ? s.conversations[s.activeId] : undefined,
  );
  const layout = useAppLayout();
  useTheme();
  const [surface, setSurface] = useState<Surface>("library");
  const [editorView, setEditorView] = useState<ViewMode>("preview");
  const [importOpen, setImportOpen] = useState(false);
  const [focusPrompt, setFocusPrompt] = useState(0);
  const [homePrompt, setHomePrompt] = useState("");
  const [homeAttachments, setHomeAttachments] = useState<Attachment[]>([]);
  const ownedHomeAttachments = useRef<Attachment[]>([]);
  const lastSurface = useRef(surface);

  const changeHomeAttachments = (attachments: Attachment[]) => {
    ownedHomeAttachments.current = attachments;
    setHomeAttachments(attachments);
  };

  useEffect(
    () => () => {
      void releaseStoredAttachments(ownedHomeAttachments.current);
    },
    [],
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (lastSurface.current === surface) return;
    lastSurface.current = surface;
    document
      .querySelector<HTMLElement>("[data-surface-title]")
      ?.focus({ preventScroll: true });
  }, [surface]);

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
    activity,
  } = useGenerator({ settings, setMessages, setFiles, setIsGenerating });

  const openSettings = useCallback(
    () => setIsSettingsOpen(true),
    [setIsSettingsOpen],
  );
  const openLibrary = () => setSurface("library");
  const openPrompt = useCallback(() => {
    if (isGenerating) return;
    setSurface("library");
    setFocusPrompt((n) => n + 1);
  }, [isGenerating]);

  const openProject = (id: string, next: Surface) => {
    const store = useConversationStore.getState();
    const target = store.conversations[id];
    if (
      !target ||
      isGenerating ||
      (next === "player" && staticProjectError(target.files))
    )
      return;
    if (store.activeId !== id) store.switchConversation(id);
    setEditorView("preview");
    setSurface(next);
  };

  const createProject = () => {
    if (!hasConfiguredModelRuntime) {
      openSettings();
      return;
    }
    const prompt = homePrompt.trim();
    if (!prompt && !homeAttachments.length) return;
    useConversationStore.getState().createConversation();
    setEditorView("preview");
    setSurface("editor");
    void generate(prompt, homeAttachments);
    setHomePrompt("");
    changeHomeAttachments([]);
  };

  const createBlank = () => {
    useConversationStore.getState().createConversation();
    setEditorView("code");
    setSurface("editor");
  };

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
      )
        return;
      if (state.activeId === conversationId) {
        updateFiles(path, content);
      } else {
        state.setFilesForConversation(conversationId, (previous) => ({
          ...previous,
          [path]: content,
        }));
      }
    },
    [updateFiles, projectIdentity],
  );

  const handleImportProject = async (
    staged: StagedProjectImport,
    signal?: AbortSignal,
  ) => {
    if (isGenerating) return { ok: false as const, error: t.product.stopFirst };
    const source = useConversationStore.getState();
    const id = source.activeId;
    const conversation = id ? source.conversations[id] : undefined;
    const identity = conversation && captureConversationIdentity(conversation);
    const result = await commitImportedProject(staged, {
      signal,
      isCurrent: () => {
        const state = useConversationStore.getState();
        return (
          state.activeId === id &&
          (!identity ||
            (id !== null &&
              isConversationIdentityCurrent(identity, state.conversations[id])))
        );
      },
    });
    if (result.ok) {
      invalidateGenerator();
      setEditorView("preview");
      setSurface("editor");
    }
    return result;
  };

  useGlobalShortcuts({
    newConversation: openPrompt,
    openSettings,
    focusChatInput: () =>
      document
        .querySelector<HTMLTextAreaElement>("textarea[data-prompt-input]")
        ?.focus(),
    stopGenerating: stop,
    isGenerating,
  });
  const paletteActions = useCommandPaletteActions({
    createConversation: openPrompt,
    openSettings,
    isGenerating,
    stop,
    compressContext,
    messagesEmpty: surface !== "editor" || messages.length === 0,
  });

  const loading = (
    <div className="grid h-full min-h-0 w-full place-items-center bg-background">
      <p role="status" className="text-sm text-muted-foreground">
        {t.app.loading}
      </p>
    </div>
  );
  if (!hasHydrated) return loading;

  const title =
    project?.title && project.title !== DEFAULT_TITLE
      ? project.title
      : t.chat.newApp;
  const assets = project?.assets ?? EMPTY_ASSETS;
  const canLaunch = Boolean(project && !staticProjectError(files));
  const openImport = () => setImportOpen(true);

  return (
    <AttachmentIntakeProvider>
      {project && surface === "player" ? (
        <Suspense fallback={loading}>
          <AppPlayer
            key={project.id}
            projectId={project.id}
            title={title}
            files={files}
            assets={assets}
            revision={previewRevision}
            onRestart={reloadPreview}
            onBack={openLibrary}
            onEdit={() => openProject(project.id, "editor")}
          />
        </Suspense>
      ) : project && surface === "editor" ? (
        <ChatInterface
          key={project.id}
          layout={layout}
          workspace={
            <Suspense fallback={loading}>
              <CodeViewer
                key={`${project.id}:${projectIdentity?.branchId}:${projectIdentity?.checkoutEpoch}`}
                conversationId={project.id}
                files={files}
                currentFile={currentFile}
                onFileSelect={setCurrentFile}
                onFileChange={handleCodeFileChange}
                onRenameFile={renameFile}
                onDeleteFile={deleteFile}
                onMoveFile={moveFile}
                defaultPreviewView={defaultPreviewView}
                viewMode={editorView}
                onViewModeChange={setEditorView}
                previewRevision={previewRevision}
                onReloadPreview={reloadPreview}
                isGenerating={isGenerating}
              />
            </Suspense>
          }
          onDownloadSource={
            Object.keys(files).length
              ? () => downloadProjectAsZip(files, assets)
              : undefined
          }
          onOpenLibrary={openLibrary}
          onOpenPrompt={openPrompt}
          onLaunch={
            canLaunch ? () => openProject(project.id, "player") : undefined
          }
          activity={
            activity?.conversationId === project.id ? activity : undefined
          }
          messages={messages}
          isGenerating={isGenerating}
          isThinkingStreaming={isThinkingStreaming}
          hasConfiguredModelRuntime={hasConfiguredModelRuntime}
          onGenerate={generate}
          onEnqueueInstruction={enqueueInstruction}
          onStop={stop}
          onOpenSettings={openSettings}
          onSetFiles={setFiles}
          onOpenProjectImport={openImport}
          onReloadPreview={reloadPreview}
          projectSupportsGeneration={!staticProjectError(files)}
          onCompressContext={compressContext}
          onRetry={retry}
          onContinue={continueTask}
          onContextClear={invalidateGenerator}
          onProjectReset={invalidateGenerator}
          onWithdrawLastMessage={withdrawLastUserMessage}
        />
      ) : (
        <AppHome
          hasConfiguredModel={hasConfiguredModelRuntime}
          focusPrompt={focusPrompt}
          input={homePrompt}
          onChange={setHomePrompt}
          attachments={homeAttachments}
          onAttachmentsChange={changeHomeAttachments}
          onCreate={createProject}
          onBlank={createBlank}
          onImport={openImport}
          onSettings={openSettings}
          onEdit={(id) => openProject(id, "editor")}
          onLaunch={(id) => openProject(id, "player")}
        />
      )}

      <CommandPalette actions={paletteActions} />
      {importOpen && (
        <Suspense fallback={null}>
          <ProjectImportDialog
            open
            hasExistingProject={surface === "editor" && isProjectInitialized}
            isGenerating={isGenerating}
            onClose={() => setImportOpen(false)}
            onImport={handleImportProject}
          />
        </Suspense>
      )}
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
