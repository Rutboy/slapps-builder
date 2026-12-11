import { describe, expect, it } from "vitest";
import {
  BUILTIN_TOOLS,
  HOST_TOOL_CATALOG,
  HOST_TOOL_RECORDS,
  getToolCapability,
} from "./tools-schema";

describe("static file tool inventory", () => {
  it("keeps the inventory unique with one definition and one presentation per tool", () => {
    const expected = [
      "delete_file",
      "list_files",
      "move_file",
      "patch_file",
      "read_files",
      "rename_file",
      "search_in_files",
      "write_file",
    ];
    expect(Object.keys(BUILTIN_TOOLS).sort()).toEqual(expected);
    expect(HOST_TOOL_RECORDS.map(({ name }) => name).sort()).toEqual(expected);
    const run = HOST_TOOL_CATALOG.openRun({});
    expect(Object.keys(run.modelTools).sort()).toEqual(expected);
    expect([...run.authority.names].sort()).toEqual(expected);
    for (const record of HOST_TOOL_RECORDS) {
      expect(record.presentation.name.en).toBeTruthy();
      expect(record.presentation.name.zh).toBeTruthy();
      expect(record.definition).toBe(
        BUILTIN_TOOLS[record.name as keyof typeof BUILTIN_TOOLS],
      );
      expect(
        record.presentation.summarizeArguments({ path: "private.txt" }),
      ).toBe("");
    }
  });

  it("retains user permissions for rename, move and delete", () => {
    expect(
      HOST_TOOL_RECORDS.filter(({ projectPermission }) => projectPermission)
        .map(({ name }) => name)
        .sort(),
    ).toEqual(["delete_file", "move_file", "rename_file"]);
    expect(getToolCapability("write_file")?.projectPermission).toBeUndefined();
  });

  it("rejects removed tools before checking their arguments", async () => {
    const run = HOST_TOOL_CATALOG.openRun({
      hostDispatcher: () => {
        throw new Error("Dispatcher must stay idle");
      },
    });
    for (const name of [
      "init_project",
      "manage_dependencies",
      "manage_env",
      "web_search",
      "execute_skill_script",
      "dispatch_subagent",
      "mcp_example",
      "update_project_design",
    ]) {
      await expect(run.dispatch({ name, input: {} })).rejects.toMatchObject({
        stage: "authority",
      });
    }
  });
});
