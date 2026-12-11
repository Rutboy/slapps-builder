import { describe, expect, it } from "vitest";
import {
  FS_TOOL_LIMITS,
  fsListFiles,
  fsPatchFile,
  fsReadFiles,
  fsRenameFile,
  fsSearchInFiles,
  fsWriteFile,
  resolveProjectPermissionImpact,
} from "./fs-tools";
import type { ProjectFiles } from "../ai/generator-types";

describe("fsPatchFile", () => {
  it("applies ordered search-and-replace patches and reports file changes", () => {
    const files: ProjectFiles = {
      "src/App.tsx": "export const title = 'old';\n",
    };

    const result = fsPatchFile(
      "src/App.tsx",
      [{ search: "'old'", replace: "'new'" }],
      files,
    );

    expect(result.changes).toEqual([
      { path: "src/App.tsx", action: "modified" },
    ]);
    expect(result.newFiles?.["src/App.tsx"]).toBe(
      "export const title = 'new';\n",
    );
  });

  it("does not modify files when no patch matches", () => {
    const files: ProjectFiles = {
      "src/App.tsx": "export const title = 'stable';\n",
    };

    const result = fsPatchFile(
      "src/App.tsx",
      [{ search: "'missing'", replace: "'new'" }],
      files,
    );

    expect(result.result).toContain("Error: none of 1 patches matched");
    expect(result.changes).toEqual([]);
    expect(result.newFiles).toBeUndefined();
  });

  it("rejects empty patch search strings", () => {
    const files: ProjectFiles = {
      "src/App.tsx": "export const title = 'stable';\n",
    };

    const result = fsPatchFile(
      "src/App.tsx",
      [{ search: "", replace: "oops" }],
      files,
    );

    expect(result.result).toContain("search must not be empty");
    expect(result.changes).toEqual([]);
    expect(result.newFiles).toBeUndefined();
  });

  it("rejects patched files that exceed the file size budget", () => {
    const files: ProjectFiles = {
      "src/App.tsx": "small",
    };

    const result = fsPatchFile(
      "src/App.tsx",
      [
        {
          search: "small",
          replace: "x".repeat(FS_TOOL_LIMITS.maxFileBytes + 1),
        },
      ],
      files,
    );

    expect(result.result).toContain("patched file file content exceeds");
    expect(result.changes).toEqual([]);
    expect(result.newFiles).toBeUndefined();
  });
});

describe("fsReadFiles", () => {
  it("limits read batch size and truncates large output", () => {
    const manyPaths = Array.from(
      { length: FS_TOOL_LIMITS.maxReadFiles + 1 },
      (_, i) => `src/${i}.ts`,
    );

    expect(fsReadFiles(manyPaths, {}).result).toContain(
      `at most ${FS_TOOL_LIMITS.maxReadFiles} files`,
    );

    const result = fsReadFiles(["src/large.ts"], {
      "src/large.ts": "x".repeat(FS_TOOL_LIMITS.maxReadOutputChars + 100),
    });

    expect(result.result).toContain("[truncated after");
    expect(result.changes).toEqual([]);
  });

  it("does not disclose environment or key files through generic reads", () => {
    const files = {
      ".env": "API_TOKEN=super-secret",
      ".env.local": "DATABASE_URL=secret",
      "certs/client.pem": "PRIVATE KEY",
      ".env.example": "API_TOKEN=",
    };

    const read = fsReadFiles(
      [".env", ".env.local", "certs/client.pem", ".env.example"],
      files,
    ).result;
    expect(read).not.toContain("super-secret");
    expect(read).not.toContain("DATABASE_URL=secret");
    expect(read).not.toContain("PRIVATE KEY");
    expect(read).toContain("API_TOKEN=");
    expect(fsListFiles(files).result).toBe(".env.example");
  });

  it("redacts static credentials found in ordinary source files", () => {
    const sentinel = "ordinary-file-secret-sentinel";
    const read = fsReadFiles(["src/config.ts"], {
      "src/config.ts": `export const config = { apiKey: "${sentinel}" };`,
    }).result;

    expect(read).not.toContain(sentinel);
    expect(read).toContain('apiKey: "[REDACTED]"');
  });
});

describe("fsWriteFile", () => {
  it("rejects files that exceed the file size budget", () => {
    const result = fsWriteFile(
      "src/large.ts",
      "x".repeat(FS_TOOL_LIMITS.maxFileBytes + 1),
      {},
    );

    expect(result.result).toContain("file content exceeds");
    expect(result.changes).toEqual([]);
    expect(result.newFiles).toBeUndefined();
  });
});

describe("fsSearchInFiles", () => {
  it("limits search results", () => {
    const files: ProjectFiles = {
      "src/large.ts": Array.from(
        { length: FS_TOOL_LIMITS.maxSearchMatches + 10 },
        (_, i) => `const match${i} = true;`,
      ).join("\n"),
    };

    const result = fsSearchInFiles("match", files);

    expect(result.result).toContain("[truncated after");
    expect(result.result.split("\n").length).toBeLessThanOrEqual(
      FS_TOOL_LIMITS.maxSearchMatches + 1,
    );
  });

  it("omits secret files from project-wide search results", () => {
    const result = fsSearchInFiles("secret", {
      ".env": "TOKEN=secret-value",
      "private.key": "secret-key",
      "src/public.ts": "export const value = 'secret-label';",
    });

    expect(result.result).toContain("src/public.ts");
    expect(result.result).not.toContain("secret-value");
    expect(result.result).not.toContain("private.key");
  });

  it("searches only the redacted projection of ordinary files", () => {
    const sentinel = "search-secret-sentinel-77";
    const files = {
      "src/config.json": `{"client_secret":"${sentinel}"}`,
    };

    expect(fsSearchInFiles(sentinel, files).result).toBe("(no matches found)");
    const keyResult = fsSearchInFiles("client_secret", files).result;
    expect(keyResult).toContain("client_secret");
    expect(keyResult).toContain("[REDACTED]");
    expect(keyResult).not.toContain(sentinel);
  });

  it("rejects unsafe or oversized regex patterns", () => {
    expect(
      fsSearchInFiles("x".repeat(FS_TOOL_LIMITS.maxSearchPatternChars + 1), {})
        .result,
    ).toContain("pattern is too long");

    expect(fsSearchInFiles("(a+)+$", { "src/a.ts": "aaaa" }).result).toContain(
      "nested quantifiers",
    );
  });

  it("bounds scanned content for project-wide search", () => {
    const files: ProjectFiles = {
      "src/huge.ts": `${"x".repeat(FS_TOOL_LIMITS.maxSearchLineChars + 200)}needle`,
      "src/late.ts": "needle",
    };

    const result = fsSearchInFiles("needle", files);

    expect(result.result).toContain("src/late.ts");
    expect(result.result).not.toContain("src/huge.ts");

    const manyFiles = Object.fromEntries(
      Array.from({ length: FS_TOOL_LIMITS.maxSearchFiles + 5 }, (_, i) => [
        `src/${i}.ts`,
        "needle",
      ]),
    );
    expect(fsSearchInFiles("missing", manyFiles).result).toContain(
      "[truncated after",
    );
  });
});

describe("fsRenameFile", () => {
  it("rejects destinations that would merge into existing folders", () => {
    const files: ProjectFiles = {
      "src/components/Button.tsx": "button",
      "src/ui/Card.tsx": "card",
    };

    const result = fsRenameFile("src/components", "src/ui", files);

    expect(result.result).toContain("destination already exists");
    expect(result.changes).toEqual([]);
    expect(result.newFiles).toBeUndefined();
  });

  it("renames a directory and rewrites relative imports to moved files", () => {
    const files: ProjectFiles = {
      "src/App.tsx": [
        'import { Button } from "./components";',
        'import ButtonDirect from "./components/Button";',
        "export function App() { return <ButtonDirect />; }",
      ].join("\n"),
      "src/components/index.ts": 'export { Button } from "./Button";\n',
      "src/components/Button.tsx":
        "export function Button() { return <button />; }\n",
    };

    const result = fsRenameFile("src/components", "src/ui", files);

    expect(result.result).toContain("OK");
    expect(result.newFiles?.["src/components/Button.tsx"]).toBeUndefined();
    expect(result.newFiles?.["src/ui/Button.tsx"]).toContain(
      "export function Button",
    );
    expect(result.newFiles?.["src/App.tsx"]).toContain('from "./ui";');
    expect(result.newFiles?.["src/App.tsx"]).toContain('from "./ui/Button";');
    expect(result.newFiles?.["src/ui/index.ts"]).toBe(
      'export { Button } from "./Button";\n',
    );
  });
});

describe("resolveProjectPermissionImpact", () => {
  it("returns no requirement for ordinary failures", async () => {
    await expect(
      resolveProjectPermissionImpact("delete_file", { path: "missing.ts" }, {}),
    ).resolves.toBeUndefined();
  });

  it("includes moved paths and automatically rewritten references", async () => {
    const impact = await resolveProjectPermissionImpact(
      "rename_file",
      { old_path: "src/old.ts", new_path: "src/new.ts" },
      {
        "src/old.ts": "export const value = 1;",
        "src/App.ts": 'import { value } from "./old";',
      },
    );

    expect(impact).toEqual({
      scope: {
        kind: "exact",
        paths: ["src/App.ts", "src/new.ts", "src/old.ts"],
      },
      affectedPaths: ["src/App.ts", "src/new.ts", "src/old.ts"],
      affectedCount: 3,
    });
  });
});
