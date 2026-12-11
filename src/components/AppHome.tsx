import { useEffect, useRef } from "react";
import { ChevronDown, Cpu, FolderUp, LayoutGrid, Settings } from "lucide-react";
import { useT } from "../i18n";
import { cn } from "../lib/utils";
import { useConversationStore } from "../store/conversation";
import { useSettingsStore } from "../store/settings";
import { getCachedModelList } from "../store/settings/ai";
import type { Attachment } from "../types";
import { ChatInput } from "./chat/ChatInput";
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
  input: string;
  onChange: (input: string) => void;
  attachments: Attachment[];
  onAttachmentsChange: (attachments: Attachment[]) => void;
  onCreate: () => void;
  onBlank: () => void;
  onImport: () => void;
  onSettings: () => void;
  onEdit: (id: string) => void;
  onLaunch: (id: string) => void;
};

function ModelPicker({ onSettings }: { onSettings: () => void }) {
  const { product: labels } = useT();
  const ai = useSettingsStore((state) => state.ai);
  const cache = useSettingsStore((state) => state.modelCache);
  const setAI = useSettingsStore((state) => state.setAI);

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
  input,
  onChange,
  attachments,
  onAttachmentsChange,
  onCreate,
  onBlank,
  onImport,
  onSettings,
  onEdit,
  onLaunch,
}: AppHomeProps) {
  const t = useT();
  const hasProjects = useConversationStore(
    (state) => Object.keys(state.conversations).length > 0,
  );
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (focusPrompt) inputRef.current?.focus();
  }, [focusPrompt]);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-background">
      <header className="shrink-0 border-b bg-card">
        <div className="mx-auto flex min-h-14 w-full max-w-6xl items-center justify-between gap-2 px-3 sm:min-h-16 sm:px-8">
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
              className="max-sm:min-h-11 max-sm:min-w-11"
            >
              <a
                href="#app-library"
                aria-label={t.sessions.title}
                title={t.sessions.title}
              >
                <LayoutGrid aria-hidden="true" />
                <span className="hidden min-[360px]:inline">
                  {t.sessions.title}
                </span>
              </a>
            </Button>
            <Button
              onClick={onImport}
              size="sm"
              variant="outline"
              aria-label={t.product.import}
              title={t.product.import}
              className="max-sm:min-h-11 max-sm:min-w-11"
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
              className="max-sm:size-11"
            >
              <Settings aria-hidden="true" />
            </Button>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 pb-12 sm:px-8">
        <section
          aria-labelledby="create-heading"
          className={cn(
            "mx-auto max-w-2xl",
            hasProjects ? "py-6 sm:py-9" : "pb-9 pt-11 sm:pb-12 sm:pt-17",
          )}
        >
          <div className={hasProjects ? "mb-4" : "mb-6 text-center sm:mb-8"}>
            <h1
              id="create-heading"
              data-surface-title
              tabIndex={-1}
              className={cn(
                "text-balance font-semibold leading-tight tracking-[-0.035em]",
                hasProjects
                  ? "text-3xl sm:text-4xl"
                  : "text-4xl sm:text-[3.5rem]",
              )}
            >
              {t.product.title}
            </h1>
            {!hasProjects && (
              <p className="mt-3 text-pretty leading-relaxed text-muted-foreground sm:text-lg">
                {t.product.subtitle}
              </p>
            )}
          </div>
          <ChatInput
            variant="create"
            compact={hasProjects}
            inputRef={inputRef}
            input={input}
            onChange={onChange}
            onSubmit={(event) => {
              event.preventDefault();
              onCreate();
            }}
            isGenerating={false}
            onStop={() => {}}
            messages={[]}
            attachments={attachments}
            onAttachmentsChange={onAttachmentsChange}
            toolbarAction={
              hasConfiguredModel ? (
                <ModelPicker onSettings={onSettings} />
              ) : undefined
            }
            onConfigureModel={hasConfiguredModel ? undefined : onSettings}
          />
          {!hasConfiguredModel && (
            <p className="mt-3 text-center text-sm text-muted-foreground">
              {t.product.modelHelp}
            </p>
          )}
          <EmptyState
            append={Boolean(input.trim())}
            onSelectSuggestion={(text) => {
              onChange(input.trim() ? input.trimEnd() + "\n\n" + text : text);
              inputRef.current?.focus();
            }}
          />
        </section>
        <SessionList onBlank={onBlank} onSelect={onEdit} onLaunch={onLaunch} />
      </main>
    </div>
  );
}
