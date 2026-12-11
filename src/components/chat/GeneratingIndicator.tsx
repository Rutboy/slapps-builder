import {
  Activity,
  CircleAlert,
  CircleCheck,
  Loader2,
  Square,
} from "lucide-react";
import { useResolvedLocale, useT } from "../../i18n";
import type { GenerationActivity } from "../../hooks/useGenerator";

export function GeneratingIndicator({
  activity,
  busy,
}: {
  activity?: GenerationActivity;
  busy: boolean;
}) {
  const { generation: labels } = useT();
  const locale = useResolvedLocale();
  const phase = activity?.phase;
  const usage = activity?.usage;
  const Icon = busy
    ? Loader2
    : phase === "completed"
      ? CircleCheck
      : phase === "stopped"
        ? Square
        : phase === "partial" || phase === "failed"
          ? CircleAlert
          : Activity;
  const count = (value: number | "unknown") =>
    typeof value === "number" ? value.toLocaleString(locale) : "—";

  return (
    <div className="border-t bg-card px-3 pt-2 text-xs text-muted-foreground">
      <div role="status" className="flex items-center gap-2 font-medium">
        <Icon
          size={15}
          className={
            busy ? "text-primary motion-safe:animate-spin" : "shrink-0"
          }
          aria-hidden="true"
        />
        <span>{phase ? labels[phase] : labels.working}</span>
      </div>
      {usage && !busy && (
        <details className="mt-1 pl-5">
          <summary className="w-fit cursor-pointer py-1">
            {labels.details}
          </summary>
          <p className="max-w-prose leading-5">
            {labels.counts
              .replace("{requests}", count(usage.modelCalls))
              .replace("{tools}", count(usage.toolCalls))
              .replace("{retries}", count(usage.retries))
              .replace("{repairs}", count(usage.repairs))}
          </p>
          <p className="leading-5">
            {labels.tokens
              .replace("{input}", count(usage.inputTokens))
              .replace("{output}", count(usage.outputTokens))}
          </p>
          <p className="leading-5">{labels.verification[usage.verification]}</p>
        </details>
      )}
    </div>
  );
}
