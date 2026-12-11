import { tool } from "ai";
import { z } from "zod";
import { HostToolCatalog } from "./host-tool-catalog";
import { HOST_TOOL_DESCRIPTORS } from "./host-tool-catalog-data";

export const BUILTIN_TOOLS = {
  list_files: tool({
    description:
      "List all file paths currently in the project. Returns one path per line, or '(empty)' if no files exist.",
    inputSchema: z.object({}),
  }),
  read_files: tool({
    description:
      "Read existing files before editing. Normally send only paths. For large files, use start_line and end_line (1-based, inclusive) to read a slice of each file.",
    inputSchema: z.object({
      paths: z
        .array(z.string())
        .describe("List of file paths relative to project root"),
      start_line: z.number().int().positive().nullish(),
      end_line: z.number().int().positive().nullish(),
    }),
  }),
  write_file: tool({
    description:
      "Create a new file or completely overwrite an existing file with the provided content.",
    inputSchema: z.object({
      path: z.string().describe("File path relative to project root"),
      content: z.string().describe("The complete file content to write"),
    }),
  }),
  patch_file: tool({
    description:
      "Apply one or more search-and-replace patches to an existing file. " +
      "Each patch replaces the FIRST occurrence of the search string. " +
      "Include enough surrounding context in 'search' to ensure uniqueness.",
    inputSchema: z.object({
      path: z.string().describe("File path to patch"),
      patches: z
        .array(
          z.object({
            search: z
              .string()
              .describe("Exact text to find (must be unique in the file)"),
            replace: z.string().describe("Text to replace the match with"),
          }),
        )
        .describe("Ordered list of search-and-replace operations"),
    }),
  }),
  search_in_files: tool({
    description: "Search for a regex pattern across all project files",
    inputSchema: z.object({
      pattern: z.string().describe("Regex pattern"),
    }),
  }),
  delete_file: tool({
    description: "Delete a file from the project.",
    inputSchema: z.object({
      path: z.string().describe("File path to delete"),
    }),
  }),
  rename_file: tool({
    description:
      "Rename or move a file (or directory prefix) to a new path. " +
      "ALWAYS auto-updates relative-path import references (./, ../) across " +
      ".ts/.tsx/.js/.jsx/.mjs/.cjs/.vue/.svelte/.css/.scss files, so callers do not need " +
      "to follow up with patch_file to fix imports. Path-alias imports (e.g. '@/foo') are NOT updated yet. " +
      "Use this instead of write_file + delete_file when changing a file's location.",
    inputSchema: z.object({
      old_path: z
        .string()
        .describe("Current file path relative to project root"),
      new_path: z.string().describe("New file path relative to project root"),
    }),
  }),
  move_file: tool({
    description:
      "Move a file into another directory, preserving its file name. " +
      "Auto-updates relative-path import references just like rename_file.",
    inputSchema: z.object({
      path: z.string().describe("Source file path"),
      target_dir: z
        .string()
        .describe("Target directory (empty string = project root)"),
    }),
  }),
};

// Platform and runtime labels also appear in historical activity records.
export type RuntimePlatform = "web" | "desktop" | "mobile";
export type ToolRuntime = "api" | "local_cli";
export type ExecutionMode = "chat" | "plan" | "auto_qa" | "subagent";
export type ToolSource =
  "project" | "builtin" | "network" | "skill" | "registry" | "mcp" | "design";
export type ToolEffect = "read_project" | "write_project";
export type ToolApproval = "none" | "session";

export interface ToolRunContext {
  readonly runId: string;
  readonly conversationId?: string;
  readonly mode: "chat";
  readonly platform: "web";
  readonly runtime: "api";
}

export const HOST_TOOL_RECORDS = HOST_TOOL_DESCRIPTORS.map((record) => ({
  ...record,
  definition: BUILTIN_TOOLS[record.name as keyof typeof BUILTIN_TOOLS],
}));

export const HOST_TOOL_CATALOG = new HostToolCatalog(HOST_TOOL_RECORDS);

export function getToolCapability(name: string) {
  return HOST_TOOL_CATALOG.get(name);
}
