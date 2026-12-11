import { useEffect, useRef, useState } from "react";
import { ArrowDown, ChevronDown, Cpu, FolderUp, Settings } from "lucide-react";
import { useT } from "../i18n";
import { useSettingsStore } from "../store/settings";
import { getCachedModelList } from "../store/settings/ai";
import type { Attachment } from "../types";
import { ChatInput } from "./chat/ChatInput";
import { releaseStoredAttachments } from "./chat/chat-input/useAttachmentIntake";
import { EmptyState } from "./chat/EmptyState";
import { SessionList } from "./chat/SessionList";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

type AppHomeProps = {
  hasConfiguredModel: boolean;
  focusPrompt: number;
  onCreate: (prompt: string, attachments: Attachment[]) => boolean;
  onBlank: () => void;
  onImport: () => void;
  onSettings: () => void;
  onEdit: (id: string) => void;
  onLaunch: (id: string) => void;
};

function ModelPicker({
  configured,
  onSettings,
}: {
  configured: boolean;
  onSettings: () => void;
}) {
  const { product: labels } = useT();
  const ai = useSettingsStore((state) => state.ai);
  const cache = useSettingsStore((state) => state.modelCache);
  const setAI = useSettingsStore((state) => state.setAI);

  if (!configured) {
    return (
      <Button type="button" variant="ghost" size="sm" onClick={onSettings}>
        <Cpu aria-hidden="true" />
        {labels.configureModel}
      </Button>
    );
  }

  const models = [...new Set([ai.model, ...getCachedModelList(ai, cache)])];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={labels.modelName.replace("{model}", ai.model)}
          className="min-w-0 max-w-40 justify-start text-muted-foreground sm:max-w-64"
        >
          <Cpu aria-hidden="true" />
          <span className="truncate">{ai.model}</span>
          <ChevronDown aria-hidden="true" className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-72">
        <DropdownMenuRadioGroup
          value={ai.model}
          onValueChange={(model) => setAI({ ...ai, model })}
        >
          {models.map((model) => (
            <DropdownMenuRadioItem key={model} value={model}>
              <span className="truncate">{model}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSettings}>
          <Settings aria-hidden="true" />
          {labels.modelSettings}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppHome({
  hasConfiguredModel,
  focusPrompt,
  onCreate,
  onBlank,
  onImport,
  onSettings,
  onEdit,
  onLaunch,
}: AppHomeProps) {
  const t = useT();
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const draftAttachments = useRef<Attachment[]>([]);

  const changeAttachments = (next: Attachment[]) => {
    draftAttachments.current = next;
    setAttachments(next);
  };

  useEffect(
    () => () => {
      void releaseStoredAttachments(draftAttachments.current);
    },
    [],
  );

  useEffect(() => {
    if (focusPrompt) inputRef.current?.focus();
  }, [focusPrompt]);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-background">
      <header className="shrink-0 border-b bg-card">
        <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-8">
          <span className="text-base font-semibold tracking-tight">
            slapps{" "}
            <span className="font-normal text-muted-foreground">builder</span>
          </span>
          <nav
            className="flex min-w-0 items-center gap-1"
            aria-label={t.product.navigation}
          >
            <Button
              asChild
              size="sm"
              variant="ghost"
              className="hidden sm:inline-flex"
            >
              <a href="#app-library">
                {t.sessions.title}
                <ArrowDown aria-hidden="true" className="size-3.5" />
              </a>
            </Button>
            <Button
              onClick={onImport}
              size="sm"
              variant="outline"
              aria-label={t.product.import}
            >
              <FolderUp aria-hidden="true" />
              <span className="hidden sm:inline">{t.product.import}</span>
            </Button>
            <Button
              onClick={onSettings}
              size="icon"
              variant="ghost"
              data-settings-focus-fallback="true"
              aria-label={t.settings.title}
              title={t.settings.title}
            >
              <Settings aria-hidden="true" />
            </Button>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 pb-12 sm:px-8">
        <section
          aria-labelledby="create-heading"
          className="mx-auto max-w-2xl pb-9 pt-11 sm:pb-12 sm:pt-17"
        >
          <div className="mb-6 text-center sm:mb-8">
            <h1
              id="create-heading"
              data-surface-title
              tabIndex={-1}
              className="text-balance text-4xl font-semibold leading-[1.07] tracking-[-0.05em] sm:text-[3.5rem]"
            >
              {t.product.title}
            </h1>
            <p className="mt-3 text-pretty leading-relaxed text-muted-foreground sm:text-lg">
              {t.product.subtitle}
            </p>
          </div>
          <ChatInput
            variant="create"
            inputRef={inputRef}
            input={input}
            onChange={setInput}
            onSubmit={(event) => {
              event.preventDefault();
              if (
                (input.trim() || attachments.length) &&
                onCreate(input.trim(), attachments)
              ) {
                draftAttachments.current = [];
              }
            }}
            isGenerating={false}
            onStop={() => {}}
            messages={[]}
            attachments={attachments}
            onAttachmentsChange={changeAttachments}
            toolbarAction={
              <ModelPicker
                configured={hasConfiguredModel}
                onSettings={onSettings}
              />
            }
          />
          {!hasConfiguredModel && (
            <p className="mt-3 text-center text-sm text-muted-foreground">
              {t.product.modelHelp}
            </p>
          )}
          <EmptyState
            onSelectSuggestion={(text) => {
              setInput(text);
              inputRef.current?.focus();
            }}
          />
        </section>
        <SessionList onBlank={onBlank} onSelect={onEdit} onLaunch={onLaunch} />
      </main>
    </div>
  );
}
