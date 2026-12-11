import { describe, expect, it } from "vitest";
import { DEFAULT_OPENAI_MODEL } from "../../lib/ai/provider-config";
import { migrateSettings, SETTINGS_VERSION } from "./migrations";

describe("migrateSettings", () => {
  it("fills only empty OpenAI-family model settings", () => {
    const compatible = migrateSettings(
      { ai: { apiType: "openai-compatible", model: "" } },
      16,
    ) as Record<string, any>;
    const openai = migrateSettings(
      { ai: { apiType: "openai", model: "   " } },
      16,
    ) as Record<string, any>;
    const custom = migrateSettings(
      { ai: { apiType: "openai-compatible", model: "local-model" } },
      16,
    ) as Record<string, any>;
    const anthropic = migrateSettings(
      { ai: { apiType: "anthropic", model: "" } },
      16,
    ) as Record<string, any>;

    expect(compatible.ai.model).toBe(DEFAULT_OPENAI_MODEL);
    expect(openai.ai.model).toBe(DEFAULT_OPENAI_MODEL);
    expect(custom.ai.model).toBe("local-model");
    expect(anthropic.ai.model).toBe("");
  });

  it("preserves plaintext API keys from older persisted settings", () => {
    const migrated = migrateSettings(
      {
        ai: {
          apiType: "openai-compatible",
          apiKey: "sk-test",
          apiBaseUrl: "https://api.example.com",
          model: "test-model",
        },
        system: {},
      },
      8,
    ) as { ai: { apiKey: string } };

    expect(migrated.ai.apiKey).toBe("sk-test");
  });

  it("adds missing system defaults for older persisted settings", () => {
    const migrated = migrateSettings({ ai: {} }, 4) as {
      system: {
        customSystemPrompt: string;
        imageCompressionEnabled: boolean;
        imageCompressionQuality: number;
      };
    };

    expect(migrated.system.customSystemPrompt).toBe("");
    expect(migrated.system.imageCompressionEnabled).toBe(true);
    expect(migrated.system.imageCompressionQuality).toBe(0.85);
  });

  it("adds custom prompts without overwriting an existing value", () => {
    expect(SETTINGS_VERSION).toBe(25);
    const missing = migrateSettings({ system: {} }, 17) as Record<string, any>;
    const existing = migrateSettings(
      { system: { customSystemPrompt: "Keep changes surgical." } },
      17,
    ) as Record<string, any>;

    expect(missing.system.customSystemPrompt).toBe("");
    expect(existing.system.customSystemPrompt).toBe("Keep changes surgical.");
  });

  it("adds and normalizes image compression settings", () => {
    const missing = migrateSettings({ system: {} }, 23) as Record<string, any>;
    const existing = migrateSettings(
      {
        system: {
          imageCompressionEnabled: false,
          imageCompressionQuality: 0.42,
        },
      },
      23,
    ) as Record<string, any>;
    const invalid = migrateSettings(
      {
        system: {
          imageCompressionEnabled: "yes",
          imageCompressionQuality: Number.NaN,
        },
      },
      23,
    ) as Record<string, any>;
    const invalidCurrent = migrateSettings(
      {
        system: {
          imageCompressionEnabled: null,
          imageCompressionQuality: 1.01,
        },
      },
      24,
    ) as Record<string, any>;

    expect(missing.system).toMatchObject({
      imageCompressionEnabled: true,
      imageCompressionQuality: 0.85,
    });
    expect(existing.system).toMatchObject({
      imageCompressionEnabled: false,
      imageCompressionQuality: 0.42,
    });
    expect(invalid.system).toMatchObject({
      imageCompressionEnabled: true,
      imageCompressionQuality: 0.85,
    });
    expect(invalidCurrent.system).toMatchObject({
      imageCompressionEnabled: true,
      imageCompressionQuality: 0.85,
    });
  });
});
