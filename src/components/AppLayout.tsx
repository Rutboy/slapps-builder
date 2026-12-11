import { useState, type ReactNode } from "react";
import { MessagesSquare, PanelsTopLeft } from "lucide-react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import type { AppLayoutMode } from "@/hooks/useAppLayout";
import { useT } from "../i18n";
import { Button } from "./ui/button";

interface AppLayoutProps {
  layout: AppLayoutMode;
  chat: ReactNode;
  workspace: ReactNode;
}

export function AppLayout({ layout, chat, workspace }: AppLayoutProps) {
  const { product: labels } = useT();
  const [panel, setPanel] = useState<"chat" | "workspace">("chat");
  const [workspaceOpened, setWorkspaceOpened] = useState(false);
  if (layout === "mobile") {
    return (
      <div
        className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-background"
        data-testid="mobile-layout"
      >
        <nav
          className="grid shrink-0 grid-cols-2 gap-1 border-b bg-card px-3 py-0.5"
          aria-label={labels.workspace}
        >
          <Button
            type="button"
            size="sm"
            variant={panel === "chat" ? "secondary" : "ghost"}
            aria-pressed={panel === "chat"}
            aria-controls="mobile-chat"
            className="min-h-11"
            onClick={() => setPanel("chat")}
          >
            <MessagesSquare aria-hidden="true" />
            {labels.chat}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={panel === "workspace" ? "secondary" : "ghost"}
            aria-pressed={panel === "workspace"}
            aria-controls="mobile-workspace"
            className="min-h-11"
            onClick={() => {
              setWorkspaceOpened(true);
              setPanel("workspace");
            }}
          >
            <PanelsTopLeft aria-hidden="true" />
            {labels.workspace}
          </Button>
        </nav>
        <section
          id="mobile-chat"
          hidden={panel !== "chat"}
          className="min-h-0 flex-1"
        >
          {chat}
        </section>
        <section
          id="mobile-workspace"
          hidden={panel !== "workspace"}
          inert={panel !== "workspace"}
          className="min-h-0 flex-1"
        >
          {workspaceOpened && workspace}
        </section>
      </div>
    );
  }

  if (layout === "tablet") {
    return (
      <ResizablePanelGroup
        orientation="vertical"
        className="h-full w-full bg-background"
      >
        <ResizablePanel
          id="project-workspace"
          className="h-full w-full min-h-0 overflow-hidden"
          defaultSize="50%"
          minSize="30%"
          maxSize="70%"
        >
          {workspace}
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel
          id="chat-interface"
          className="h-full w-full min-h-0 overflow-hidden"
          defaultSize="50%"
          minSize="30%"
          maxSize="70%"
        >
          {chat}
        </ResizablePanel>
      </ResizablePanelGroup>
    );
  }

  return (
    <ResizablePanelGroup className="h-full w-full bg-background">
      <ResizablePanel
        id="chat-interface"
        className="h-full min-h-0 w-full shrink-0 overflow-hidden md:w-100 md:flex-1"
        defaultSize="30%"
        minSize={320}
        maxSize="50%"
      >
        {chat}
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel
        id="project-workspace"
        className="flex h-full w-full min-w-0 overflow-hidden"
      >
        {workspace}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
