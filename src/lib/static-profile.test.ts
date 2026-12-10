import { expect, test } from "vitest";
import { selectStaticTools, staticProjectError } from "./static-profile";

test("the model receives only tools that share the editable project files", () => {
  const tool = {};
  expect(
    selectStaticTools({
      read_files: tool,
      patch_file: tool,
      manage_dependencies: tool,
      web_fetch: tool,
      execute_command: tool,
      mcp__test__tool: tool,
    }),
  ).toEqual({ read_files: tool, patch_file: tool });
});

test("only static projects with a root entry can launch", () => {
  expect(
    staticProjectError({ "index.html": "", "scripts/main.js": "" }),
  ).toBeUndefined();
  expect(
    staticProjectError({ "index.html": "", "package.json": "{}" }),
  ).toBeTruthy();
  expect(
    staticProjectError({ "index.html": "", "server/api.ts": "" }),
  ).toBeTruthy();
  expect(staticProjectError({ "pages/index.html": "" })).toBeTruthy();
});
