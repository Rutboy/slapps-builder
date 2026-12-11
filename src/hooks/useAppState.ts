import { useState, useCallback, useMemo } from "react";
import { useSettingsStore } from "../store/settings";
import { useConversationStore } from "../store/conversation";
import { captureConversationIdentity } from "../lib/conversation/branches";
import type { Message, ProjectFiles } from "../types";

// Stable default references to avoid infinite re-render with useSyncExternalStore
const EMPTY_FILES: ProjectFiles = {};
const EMPTY_MESSAGES: Message[] = [];

export function useAppState() {
  // ── Conversation state from zustand ──
  const activeConv = useConversationStore((s) =>
    s.activeId ? (s.conversations[s.activeId] ?? null) : null,
  );
  const projectIdentity = useMemo(
    () => (activeConv ? captureConversationIdentity(activeConv) : null),
    [activeConv?.id, activeConv?.activeBranchId, activeConv?.checkoutEpoch],
  );
  const files = activeConv?.files ?? EMPTY_FILES;
  const messages = activeConv?.messages ?? EMPTY_MESSAGES;
  const defaultPreviewView = activeConv?.defaultPreviewView ?? "desktop";
  const isProjectInitialized = activeConv?.isProjectInitialized ?? false;

  const setMessages = useConversationStore((s) => s.setMessages);
  const setFiles = useConversationStore((s) => s.setFiles);
  const setCurrentFile = useConversationStore((s) => s.setActiveFile);
  const currentFile =
    activeConv?.activeFile && activeConv.activeFile in files
      ? activeConv.activeFile
      : (Object.keys(files)[0] ?? "index.html");

  // ── Settings state from zustand ──
  const settings = useSettingsStore((s) => s.ai);
  const systemSettings = useSettingsStore((s) => s.system);
  const setAI = useSettingsStore((s) => s.setAI);
  const setSystem = useSettingsStore((s) => s.setSystem);
  const isAIConfigured = useSettingsStore((s) => s.isAIConfigured);
  const hasConfiguredModelRuntime = isAIConfigured();
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [previewRevision, setPreviewRevision] = useState(0);

  const reloadPreview = useCallback(() => {
    setPreviewRevision((k) => k + 1);
  }, []);

  return {
    projectIdentity,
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
    handleSaveSettings: setAI,
    systemSettings,
    handleSaveSystemSettings: setSystem,
    defaultPreviewView,
    previewRevision,
    reloadPreview,
    isProjectInitialized,
  };
}
