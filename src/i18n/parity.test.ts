import { describe, expect, it } from "vitest";
import { ru } from "./ru";
import { en } from "./en";
import { zh } from "./zh";

type Leaves = Map<string, string>;

function collectLeaves(value: unknown, path: string, out: Leaves): void {
  if (typeof value === "string") {
    out.set(path, value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectLeaves(item, `${path}[${index}]`, out),
    );
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      collectLeaves(child, path ? `${path}.${key}` : key, out);
    }
    return;
  }
  throw new Error(`Unsupported translation value at ${path}: ${typeof value}`);
}

function placeholdersOf(text: string): string[] {
  return [...new Set(text.match(/\{[A-Za-z0-9_]+\}/g) ?? [])].sort();
}

const enLeaves: Leaves = new Map();
collectLeaves(en, "", enLeaves);

describe.each([
  ["Chinese", zh],
  ["Russian", ru],
] as const)("i18n parity in %s", (_name, translations) => {
  const leaves: Leaves = new Map();
  collectLeaves(translations, "", leaves);

  it("defines the same keys as English", () => {
    expect([...leaves.keys()].sort()).toEqual([...enLeaves.keys()].sort());
  });

  it("uses the same placeholders for every key", () => {
    const mismatched = [...enLeaves]
      .filter(
        ([key, text]) =>
          placeholdersOf(leaves.get(key) ?? "").join(",") !==
          placeholdersOf(text).join(","),
      )
      .map(([key]) => key);
    expect(mismatched).toEqual([]);
  });
});
