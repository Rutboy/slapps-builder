import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ConfirmationDialogHost } from "./components/ConfirmationDialogHost";
import { TooltipProvider } from "./components/ui/tooltip";
import "./index.css";

async function bootstrap() {
  const { startProjectArchiveLifecycle } =
    await import("./lib/project-archives/service");
  const stopProjectArchives = startProjectArchiveLifecycle();
  import.meta.hot?.dispose(stopProjectArchives);

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <TooltipProvider>
        <ConfirmationDialogHost />
        <App />
      </TooltipProvider>
    </StrictMode>,
  );
}

void bootstrap();
