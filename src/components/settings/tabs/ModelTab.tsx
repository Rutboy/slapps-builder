import { useState, useEffect, useCallback, useRef } from "react";
import { Key, Globe, Cpu, RefreshCw } from "lucide-react";
import { useSettingsStore } from "../../../store/settings";
import { getCachedModelList } from "../../../store/settings/ai";
import { redactSensitiveText } from "../../../lib/utils/message-security";
import type { AISettings } from "../../../store/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  fetchModelList,
  defaultModelForApiType,
  DEFAULT_BASE_URLS,
  resolveBaseURL,
} from "@/lib/ai/provider-config";
import type { ApiType } from "@/lib/ai/provider-config";
import { useT } from "../../../i18n";
import type { ModelFieldErrors } from "../SettingsDialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const API_ENDPOINTS: Record<ApiType, string> = {
  "openai-compatible": "/chat/completions",
  openai: "/responses",
  anthropic: "/messages",
  google: "/models",
};

interface ModelTabProps {
  formData: AISettings;
  setFormData: (v: AISettings) => void;
  errors?: ModelFieldErrors;
}

export function ModelTab({
  formData,
  setFormData,
  errors = {},
}: ModelTabProps) {
  const t = useT();
  const modelCache = useSettingsStore((s) => s.modelCache);
  const setModelCache = useSettingsStore((s) => s.setModelCache);
  const clearModelCache = useSettingsStore((s) => s.clearModelCache);
  const cachedModels = getCachedModelList(formData, modelCache);
  const [models, setModels] = useState(cachedModels);
  const [fetchFailed, setFetchFailed] = useState(cachedModels.length === 0);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const loadingKeyRef = useRef<string>("");

  const fetchModels = useCallback(async () => {
    if (!formData.apiBaseUrl || !formData.apiKey) {
      setModels([]);
      setFetchFailed(true);
      setFetchError(null);
      clearModelCache();
      return;
    }
    const currentKey = `${formData.apiType}-${formData.apiBaseUrl}-${formData.apiKey}`;
    if (loadingKeyRef.current === currentKey) return;

    setIsLoading(true);
    setIsRefreshing(true);
    loadingKeyRef.current = currentKey;
    try {
      const ids = await fetchModelList(
        formData.apiType,
        formData.apiBaseUrl,
        formData.apiKey,
      );
      setModels(ids);
      setFetchFailed(false);
      setFetchError(null);
      setModelCache({
        models: ids,
        apiType: formData.apiType,
        apiBaseUrl: formData.apiBaseUrl,
        apiKey: formData.apiKey,
      });
    } catch (error) {
      setModels([]);
      setFetchFailed(true);
      setFetchError(
        redactSensitiveText(
          (error instanceof Error ? error.message : String(error)).replaceAll(
            formData.apiKey,
            "[redacted]",
          ),
        ).slice(0, 300),
      );
      clearModelCache();
    } finally {
      loadingKeyRef.current = "";
      setIsLoading(false);
      setTimeout(() => setIsRefreshing(false), 600);
    }
  }, [
    formData.apiType,
    formData.apiBaseUrl,
    formData.apiKey,
    setModelCache,
    clearModelCache,
  ]);

  useEffect(() => {
    if (!formData.apiBaseUrl || !formData.apiKey) {
      setModels([]);
      setFetchFailed(true);
      setFetchError(null);
      return;
    }
    const cached = getCachedModelList(
      formData,
      useSettingsStore.getState().modelCache,
    );
    if (cached.length > 0) {
      setModels(cached);
      setFetchFailed(false);
      setFetchError(null);
      return;
    }
    const timer = setTimeout(() => {
      fetchModels();
    }, 500);
    return () => clearTimeout(timer);
  }, [formData.apiType, formData.apiBaseUrl, formData.apiKey]);

  const handleApiTypeChange = (v: string) => {
    const apiType = v as ApiType;
    setFormData({
      ...formData,
      apiType,
      apiBaseUrl: DEFAULT_BASE_URLS[apiType],
      model: defaultModelForApiType(apiType),
    });
    setModels([]);
    setFetchFailed(true);
    setFetchError(null);
    clearModelCache();
  };

  const showDropdown = models.length > 0 && !fetchFailed;
  const displayModels =
    showDropdown && formData.model && !models.includes(formData.model)
      ? [formData.model, ...models]
      : models;
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="apiType">
          <Cpu size={16} className="inline mr-1" />
          {t.settings.apiType?.label ?? "API Type"}
        </Label>
        <Select value={formData.apiType} onValueChange={handleApiTypeChange}>
          <SelectTrigger id="apiType" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="openai-compatible">
              OpenAI Compatible{" "}
              <span className="text-blue-500">/v1/chat/completions</span>
            </SelectItem>
            <SelectItem value="openai">
              OpenAI <span className="text-indigo-500">/v1/responses</span>
            </SelectItem>
            <SelectItem value="anthropic">
              Anthropic <span className="text-amber-500">/v1/messages</span>
            </SelectItem>
            <SelectItem value="google">
              Google <span className="text-rose-500">/v1beta/models</span>
            </SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          {t.settings.apiType?.hint ?? "Select the API provider type"}
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="apiKey">
          <Key size={16} className="inline mr-1" />
          {t.settings.apiKey.label}
        </Label>
        <Input
          id="apiKey"
          type="password"
          value={formData.apiKey}
          aria-invalid={Boolean(errors.apiKey)}
          aria-describedby={errors.apiKey ? "apiKey-error" : "apiKey-hint"}
          onChange={(e) => setFormData({ ...formData, apiKey: e.target.value })}
          placeholder="sk-..."
        />
        <p id="apiKey-hint" className="text-xs text-muted-foreground">
          {t.settings.apiKey.hint}
        </p>
        {errors.apiKey && (
          <p
            id="apiKey-error"
            role="alert"
            className="text-xs text-destructive"
          >
            {errors.apiKey}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="apiBaseUrl">
          <Globe size={16} className="inline mr-1" />
          {t.settings.apiBaseUrl.label}
        </Label>
        <Input
          id="apiBaseUrl"
          type="text"
          value={formData.apiBaseUrl}
          aria-invalid={Boolean(errors.apiBaseUrl)}
          aria-describedby={
            errors.apiBaseUrl ? "apiBaseUrl-error" : "apiBaseUrl-preview"
          }
          onChange={(e) =>
            setFormData({ ...formData, apiBaseUrl: e.target.value })
          }
          placeholder={DEFAULT_BASE_URLS[formData.apiType]}
        />
        <p
          id="apiBaseUrl-preview"
          className="text-xs text-muted-foreground break-all"
        >
          {t.settings.apiBaseUrl.preview}:{" "}
          {resolveBaseURL(
            formData.apiBaseUrl || DEFAULT_BASE_URLS[formData.apiType],
            formData.apiType,
          ) + API_ENDPOINTS[formData.apiType]}
        </p>
        {errors.apiBaseUrl && (
          <p
            id="apiBaseUrl-error"
            role="alert"
            className="text-xs text-destructive"
          >
            {errors.apiBaseUrl}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="model">
          <Cpu size={16} className="inline mr-1" />
          {t.settings.model.label}
        </Label>
        {showDropdown ? (
          <div className="flex gap-2">
            <Select
              value={formData.model}
              onValueChange={(v) => setFormData({ ...formData, model: v })}
            >
              <SelectTrigger
                id="model"
                className="w-full"
                aria-invalid={Boolean(errors.model)}
                aria-describedby={errors.model ? "model-error" : "model-hint"}
              >
                <SelectValue placeholder={t.settings.model.selectPlaceholder} />
              </SelectTrigger>
              <SelectContent>
                {displayModels.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="shrink-0 size-9"
                  aria-label={t.settings.refreshModels}
                  onClick={(e) => {
                    e.preventDefault();
                    fetchModels();
                  }}
                  disabled={isLoading}
                >
                  <RefreshCw
                    size={14}
                    className={cn(isRefreshing && "animate-spin")}
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t.settings.refreshModels}</TooltipContent>
            </Tooltip>
          </div>
        ) : (
          <div className="flex gap-2">
            <Input
              id="model"
              type="text"
              value={formData.model}
              aria-invalid={Boolean(errors.model)}
              aria-describedby={errors.model ? "model-error" : "model-hint"}
              onChange={(e) =>
                setFormData({ ...formData, model: e.target.value })
              }
              placeholder={t.settings.model.hint}
              className="flex-1"
            />
            {formData.apiBaseUrl && formData.apiKey && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="shrink-0 size-9"
                    aria-label={t.settings.refreshModels}
                    onClick={(e) => {
                      e.preventDefault();
                      fetchModels();
                    }}
                    disabled={isLoading}
                  >
                    <RefreshCw
                      size={14}
                      className={cn(isRefreshing && "animate-spin")}
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t.settings.refreshModels}</TooltipContent>
              </Tooltip>
            )}
          </div>
        )}
        <p id="model-hint" className="text-xs text-muted-foreground">
          {t.settings.model.hint}
        </p>
        {errors.model && (
          <p id="model-error" role="alert" className="text-xs text-destructive">
            {errors.model}
          </p>
        )}
        {fetchError && (
          <p role="status" className="text-xs text-destructive break-words">
            {t.settings.connectionFailed}: {fetchError}
          </p>
        )}
      </div>
    </>
  );
}
