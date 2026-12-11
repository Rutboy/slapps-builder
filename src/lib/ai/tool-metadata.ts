import {
  FilePen,
  FilePenLine,
  Files,
  FolderOpen,
  Search,
  Trash2,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { HOST_TOOL_DESCRIPTORS } from "./host-tool-catalog-data";

export interface ToolMeta {
  iconComponent: LucideIcon;
  iconClass: string;
}

type IconPresentation = Pick<ToolMeta, "iconComponent" | "iconClass">;

/** Icon keys are declared by HostToolRecord; this is only the UI adapter from
 * those stable keys to the current Lucide presentation. */
const ICON_PRESENTATION: Readonly<Record<string, IconPresentation>> = {
  project: { iconComponent: FilePen, iconClass: "text-green-500" },
  "folder-open": { iconComponent: FolderOpen, iconClass: "text-yellow-500" },
  files: { iconComponent: Files, iconClass: "text-blue-400" },
  "file-pen": { iconComponent: FilePen, iconClass: "text-green-500" },
  patch: { iconComponent: Wrench, iconClass: "text-orange-400" },
  delete: { iconComponent: Trash2, iconClass: "text-red-400" },
  "project-search": { iconComponent: Search, iconClass: "text-amber-500" },
  "file-move": { iconComponent: FilePenLine, iconClass: "text-cyan-500" },
};

const FALLBACK_ICON: IconPresentation = {
  iconComponent: Wrench,
  iconClass: "text-slate-500",
};

export const TOOL_METADATA: Record<string, ToolMeta> = Object.fromEntries(
  HOST_TOOL_DESCRIPTORS.map((record) => {
    const icon =
      ICON_PRESENTATION[record.presentation.iconKey] ?? FALLBACK_ICON;
    return [
      record.name,
      {
        ...icon,
      } satisfies ToolMeta,
    ];
  }),
);
