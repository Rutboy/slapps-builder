import { Button } from "@/components/ui/button";
import { BriefcaseBusiness, CheckCheck, Coffee } from "lucide-react";
import { useT } from "../../i18n";

interface EmptyStateProps {
  onSelectSuggestion: (text: string) => void;
}

export function EmptyState({ onSelectSuggestion }: EmptyStateProps) {
  const t = useT();
  const suggestions = [
    { Icon: BriefcaseBusiness, ...t.empty.suggestions.portfolio },
    { Icon: CheckCheck, ...t.empty.suggestions.tasks },
    { Icon: Coffee, ...t.empty.suggestions.cafe },
  ];

  return (
    <div
      role="group"
      aria-label={t.empty.suggestionsLabel}
      className="mt-4 flex flex-wrap justify-center gap-2"
    >
      {suggestions.map(({ Icon, title, prompt }) => (
        <Button
          key={title}
          type="button"
          variant="outline"
          size="sm"
          className="h-auto min-h-8 whitespace-normal text-left text-xs font-normal"
          onClick={() => onSelectSuggestion(prompt)}
        >
          <Icon aria-hidden="true" className="text-muted-foreground" />
          {title}
        </Button>
      ))}
    </div>
  );
}
