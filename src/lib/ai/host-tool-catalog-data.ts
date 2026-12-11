import type {
  HostToolRecord,
  HostToolProjectPermission,
} from "./host-tool-catalog";
import { resolveProjectPermissionImpact } from "../tools/fs-tools";

const TOOL_ZH_NAMES: Readonly<Record<string, string>> = Object.freeze({
  list_files: "列出文件",
  read_files: "读取文件",
  write_file: "写入文件",
  patch_file: "修改文件",
  search_in_files: "搜索文件",
  delete_file: "删除文件",
  rename_file: "重命名文件",
  move_file: "移动文件",
});

const TOOL_ICON_KEYS: Readonly<Record<string, string>> = Object.freeze({
  list_files: "folder-open",
  read_files: "files",
  write_file: "file-pen",
  patch_file: "patch",
  delete_file: "delete",
  search_in_files: "project-search",
  rename_file: "file-move",
  move_file: "file-move",
});

function englishName(name: string): string {
  return name
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function fileTool(
  name: string,
  effect: "read_project" | "write_project",
  projectPermission?: HostToolProjectPermission,
): HostToolRecord {
  return Object.freeze({
    name,
    source: "project",
    effects: [effect],
    approval: projectPermission ? "session" : "none",
    presentation: Object.freeze({
      name: Object.freeze({
        en: englishName(name),
        zh: TOOL_ZH_NAMES[name] ?? name,
      }),
      iconKey: TOOL_ICON_KEYS[name] ?? "project",
      summarizeArguments: () => "",
    }),
    projectPermission,
  } satisfies HostToolRecord);
}

export const HOST_TOOL_DESCRIPTORS: readonly HostToolRecord[] = Object.freeze([
  fileTool("list_files", "read_project"),
  fileTool("read_files", "read_project"),
  fileTool("search_in_files", "read_project"),
  fileTool("write_file", "write_project"),
  fileTool("patch_file", "write_project"),
  fileTool("delete_file", "write_project", {
    operation: "delete",
    sessionEligible: true,
    resolve: (input, files) =>
      resolveProjectPermissionImpact("delete_file", input, files),
  }),
  fileTool("rename_file", "write_project", {
    operation: "move",
    sessionEligible: true,
    resolve: (input, files) =>
      resolveProjectPermissionImpact("rename_file", input, files),
  }),
  fileTool("move_file", "write_project", {
    operation: "move",
    sessionEligible: true,
    resolve: (input, files) =>
      resolveProjectPermissionImpact("move_file", input, files),
  }),
]);
