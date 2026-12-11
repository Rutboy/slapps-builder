import { afterEach, describe, expect, it, vi } from "vitest";

function createMemoryStorage() {
  const records = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return records.size;
    },
    clear: vi.fn(() => records.clear()),
    getItem: vi.fn((key: string) => records.get(key) ?? null),
    key: vi.fn((index: number) => [...records.keys()][index] ?? null),
    removeItem: vi.fn((key: string) => records.delete(key)),
    setItem: vi.fn((key: string, value: string) => records.set(key, value)),
  };

  return { records, storage };
}

describe("settings persistence", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("persists the AI API key across reload and clears the test value", async () => {
    const { records, storage } = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);

    const firstLoad = await import("./index");
    firstLoad.useSettingsStore.getState().setAI({
      ...firstLoad.useSettingsStore.getState().ai,
      apiType: "openai-compatible",
      apiKey: "sk-local-persistence-test",
      apiBaseUrl: "https://api.example.com/v1",
      model: "test-model",
    });

    await vi.waitFor(() => {
      expect(records.get("open-builder-settings")).toContain(
        "sk-local-persistence-test",
      );
    });

    vi.resetModules();
    const secondLoad = await import("./index");
    await secondLoad.useSettingsStore.persist.rehydrate();

    expect(secondLoad.useSettingsStore.getState().ai.apiKey).toBe(
      "sk-local-persistence-test",
    );

    secondLoad.useSettingsStore.getState().resetAll();
    await vi.waitFor(() => {
      expect(records.get("open-builder-settings")).not.toContain(
        "sk-local-persistence-test",
      );
    });
  });

  it("keeps API runtime configuration validation unchanged", async () => {
    const { storage } = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
    const { useSettingsStore } = await import("./index");

    useSettingsStore.getState().setAI({
      ...useSettingsStore.getState().ai,
      apiKey: "",
      apiBaseUrl: "https://api.example.com/v1",
      model: "example-model",
    });
    expect(useSettingsStore.getState().isAIConfigured()).toBe(false);

    useSettingsStore.getState().setAI({
      ...useSettingsStore.getState().ai,
      apiKey: "sk-test",
    });
    expect(useSettingsStore.getState().isAIConfigured()).toBe(true);
  });

  it("normalizes image compression settings on set and same-version hydration", async () => {
    const { storage } = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
    const { useSettingsStore } = await import("./index");
    const currentSystem = useSettingsStore.getState().system;

    useSettingsStore.getState().setSystem({
      ...currentSystem,
      imageCompressionEnabled: "yes",
      imageCompressionQuality: Number.POSITIVE_INFINITY,
    } as never);

    expect(useSettingsStore.getState().system).toMatchObject({
      ...currentSystem,
      imageCompressionEnabled: true,
      imageCompressionQuality: 0.85,
    });

    storage.setItem(
      "open-builder-settings",
      JSON.stringify({
        state: { system: { imageCompressionEnabled: false } },
        version: 24,
      }),
    );
    await useSettingsStore.persist.rehydrate();

    expect(useSettingsStore.getState().system).toMatchObject({
      imageCompressionEnabled: false,
      imageCompressionQuality: 0.85,
    });
  });
});
