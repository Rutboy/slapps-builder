import { Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "../../i18n";

interface SettingsWarningProps {
  onOpenSettings: () => void;
}

export function SettingsWarning({ onOpenSettings }: SettingsWarningProps) {
  const t = useT();

  return (
    <Card className="bg-muted/50 p-4 shadow-none">
      <div className="flex items-start gap-3">
        <Settings
          aria-hidden="true"
          size={20}
          className="mt-0.5 shrink-0 text-muted-foreground"
        />
        <div className="flex-1">
          <h3 className="mb-1 text-sm font-medium">{t.warning.title}</h3>
          <p className="mb-3 text-xs leading-5 text-muted-foreground">
            {t.warning.desc}
          </p>
          <Button onClick={onOpenSettings} size="sm">
            {t.warning.openSettings}
          </Button>
        </div>
      </div>
    </Card>
  );
}
