import { useState, memo } from "react";
import { ChevronRight, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { FileTreeView } from "./FileTreeView";
import { useT } from "../../i18n";
import type { ToolBlock } from "../../types";
import { TOOL_METADATA } from "../../lib/ai/tool-metadata";
import { CANCELLED_TOOL_OUTPUT_KIND } from "../../lib/ai/run-guard";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";

export const TOOL_CARD_LIMITS = { maxResultDisplayChars: 120_000 } as const;

const TOOL_ICONS: Record<string, React.ReactNode> = Object.fromEntries(
  Object.entries(TOOL_METADATA).map(([name, meta]) => {
    const Icon = meta.iconComponent;
    return [name, <Icon size={14} className={meta.iconClass} />];
  }),
);

function truncateToolCardText(
  value: string,
  truncatedMessage?: string,
): string {
  if (value.length <= TOOL_CARD_LIMITS.maxResultDisplayChars) return value;
  return (
    value.slice(0, TOOL_CARD_LIMITS.maxResultDisplayChars) +
    `\n\n[${truncatedMessage ?? `truncated in UI after ${TOOL_CARD_LIMITS.maxResultDisplayChars} chars`}]`
  );
}

function cancelledToolReason(output?: ToolBlock["toolOutput"]) {
  const data = output?.structuredContent;
  if (
    !data ||
    typeof data !== "object" ||
    !("kind" in data) ||
    data.kind !== CANCELLED_TOOL_OUTPUT_KIND
  )
    return undefined;
  const reason = "reason" in data ? data.reason : undefined;
  return reason === "user-stopped" || reason === "conversation-switched"
    ? reason
    : "interrupted";
}

type ToolCardStatus = "running" | "completed" | "failed" | "aborted";

export function classifyToolCardStatus(
  _toolName: string,
  result: string,
  toolOutput?: ToolBlock["toolOutput"],
): ToolCardStatus {
  if (cancelledToolReason(toolOutput)) return "aborted";
  if (!result && !toolOutput) return "running";
  if (toolOutput?.isError || result.startsWith("Error")) return "failed";
  if (
    result.startsWith("{") &&
    result.length <= TOOL_CARD_LIMITS.maxResultDisplayChars
  ) {
    try {
      const summary = JSON.parse(result) as { ok?: boolean; success?: boolean };
      if (summary.ok === false || summary.success === false) return "failed";
    } catch {
      // Text results may begin with a brace without being structured summaries.
    }
  }
  return "completed";
}

type ToolCallCardProps = Omit<ToolBlock, "type" | "id"> & {
  status?: ToolCardStatus | "aborted";
};

export const ToolCallCard = memo(function ToolCallCard({
  toolName,
  title,
  path,
  paths,
  result,
  toolOutput,
  status: explicitStatus,
}: ToolCallCardProps) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const truncatedMessage = t.tool.truncatedInUi.replace(
    "{count}",
    String(TOOL_CARD_LIMITS.maxResultDisplayChars),
  );
  const displayResult = result
    ? truncateToolCardText(result, truncatedMessage)
    : result;
  const inferredStatus = classifyToolCardStatus(toolName, result, toolOutput);
  const status =
    explicitStatus === "completed" && inferredStatus !== "running"
      ? inferredStatus
      : (explicitStatus ?? inferredStatus);
  const hasDetails = Boolean(result || toolOutput || status !== "running");
  const statusLabel =
    status === "aborted"
      ? t.tool.cancelledReasons[
          cancelledToolReason(toolOutput) ?? "interrupted"
        ]
      : t.tool.status[status];
  return (
    <Collapsible
      open={expanded}
      onOpenChange={setExpanded}
      className="border border-border/60 rounded-lg overflow-hidden bg-muted/30"
    >
      <CollapsibleTrigger
        type="button"
        className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-muted/50 transition-colors cursor-pointer"
      >
        <span className="flex items-center shrink-0">
          {TOOL_ICONS[toolName] ?? (
            <Wrench size={14} className="text-muted-foreground" />
          )}
        </span>
        <span className="text-xs font-medium flex-1 text-foreground">
          {title}
        </span>
        {paths && paths.length > 0 ? (
          <Badge variant="secondary" className="text-xs font-mono h-5">
            {paths.length} {t.tool.files}
          </Badge>
        ) : path ? (
          <Badge
            variant="secondary"
            className="text-xs font-mono h-5 max-w-35 truncate"
          >
            {path.split("/").pop()}
          </Badge>
        ) : null}
        <span
          className={cn(
            "w-1.5 h-1.5 rounded-full shrink-0",
            status === "running" && "bg-yellow-400 animate-pulse",
            status === "completed" && "bg-green-500",
            status === "failed" && "bg-red-500",
            status === "aborted" && "bg-muted-foreground",
          )}
          aria-hidden="true"
        />
        <span
          className={
            status === "aborted" ? "text-xs text-muted-foreground" : "sr-only"
          }
        >
          {statusLabel}
        </span>
        <ChevronRight
          size={13}
          className={cn(
            "text-muted-foreground transition-transform duration-300 shrink-0",
            expanded && "rotate-90",
          )}
        />
      </CollapsibleTrigger>

      {hasDetails && (
        <CollapsibleContent>
          <div className="px-3 py-2 border-t border-border/60 bg-muted/20">
            {status === "aborted" ? (
              <p className="text-xs text-muted-foreground">{statusLabel}</p>
            ) : !result ? (
              <p className="text-xs text-muted-foreground">
                {t.tool.emptyResult}
              </p>
            ) : toolName === "list_files" && status === "completed" ? (
              <FileTreeView content={displayResult} />
            ) : toolName === "read_files" &&
              paths?.length &&
              status === "completed" ? (
              <FileTreeView content={paths.join("\n")} />
            ) : (
              <pre className="text-xs font-mono whitespace-pre-wrap text-muted-foreground leading-relaxed">
                {displayResult}
              </pre>
            )}
          </div>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
});
