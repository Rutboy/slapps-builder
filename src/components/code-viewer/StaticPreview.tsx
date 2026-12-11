import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ProjectAssets, ProjectFiles } from "../../types";
import { staticProjectError } from "../../lib/static-profile";
import {
  publishStaticSnapshot,
  type PublishedSnapshot,
} from "../../lib/project-runtime/static-snapshot";
import { inspectProjectDependencies } from "../../lib/library-registry.mjs";
import {
  bindStorageFrame,
  type StorageControls as Controls,
  type TestProfile,
} from "../../lib/project-runtime/storage-bridge";
import { StorageControls } from "./StorageControls";
import { Button } from "../ui/button";
import { useT } from "../../i18n";

function StaticFrame({
  url,
  id,
  proof,
  localSdk,
  app,
  profile,
  viewer,
  onControl,
}: PublishedSnapshot & {
  app: string;
  profile: TestProfile;
  viewer: string;
  onControl: (id: string, controls: Controls | undefined) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { storage: labels } = useT();
  const [errors, setErrors] = useState<string[]>([]);
  useLayoutEffect(() => {
    if (!proof || !frame.current) return;
    return bindStorageFrame(
      frame.current,
      { app, profile, viewer, snapshot: id, proof },
      (controls) => onControl(id, controls),
    );
  }, [app, id, onControl, profile, proof, viewer]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== "null" ||
        event.source !== frame.current?.contentWindow
      )
        return;
      const { type, snapshot, message } = event.data ?? {};
      if (
        type !== "static-runtime-error" ||
        snapshot !== id ||
        typeof message !== "string" ||
        !message.length ||
        message.length > 500
      )
        return;
      const report = proof ? labels.runtimeError : message;
      setErrors((previous) =>
        previous.length >= 5 || previous.includes(report)
          ? previous
          : [...previous, report],
      );
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [id, proof, labels.runtimeError]);

  return (
    <>
      {localSdk && (
        <p className="shrink-0 border-b px-3 py-1 text-sm">
          {labels.localBuild}
        </p>
      )}
      <iframe
        ref={frame}
        title={labels.frame}
        className="min-h-0 w-full flex-1 border-0 bg-white"
        src={url}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
      />
      {errors.length > 0 && (
        <div
          role="log"
          aria-label={labels.javascriptErrors}
          className="max-h-28 overflow-auto border-t p-2 text-sm text-destructive"
        >
          {errors.map((error) => (
            <p key={error} className="break-all">
              {error}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

export function StaticPreview({
  app,
  files,
  assets,
  revision,
  onReload,
  showData = false,
}: {
  app: string;
  files: ProjectFiles;
  assets: ProjectAssets;
  revision: number;
  onReload: () => void;
  showData?: boolean;
}) {
  const unsupported = staticProjectError(files);
  const { storage: labels } = useT();
  const [viewer] = useState(() => crypto.randomUUID());
  const [profile, setProfile] = useState<TestProfile>(() =>
    sessionStorage.getItem("slapps-test-profile") === "B" ? "B" : "A",
  );
  const [snapshot, setSnapshot] = useState<{
    published: PublishedSnapshot;
    profile: TestProfile;
    files: ProjectFiles;
    assets: ProjectAssets;
    revision: number;
  }>();
  const [error, setError] = useState<string>();
  const [control, setControl] = useState<{ id: string; controls: Controls }>();
  const onControl = useCallback(
    (id: string, controls: Controls | undefined) => {
      setControl((current) =>
        controls ? { id, controls } : current?.id === id ? undefined : current,
      );
    },
    [],
  );
  const usesStorage = inspectProjectDependencies(files).libraries.some(
    ({ id }) => id === "slapps-sdk",
  );

  useEffect(() => {
    if (unsupported) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { snapshot: published } = await publishStaticSnapshot(
          files,
          assets,
          viewer,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setError(undefined);
          if (published)
            setSnapshot({ published, profile, files, assets, revision });
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setSnapshot(undefined);
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [files, assets, revision, unsupported, viewer, profile]);

  const problem = unsupported ?? error;
  if (problem)
    return (
      <div className="grid min-h-0 flex-1 place-content-center gap-3 overflow-auto px-6 py-5 text-center">
        <p role="alert" className="text-sm text-destructive">
          {unsupported
            ? labels.noPreview
            : usesStorage
              ? labels.sdkPreviewFailed
              : labels.previewFailed}
        </p>
        {!unsupported && (
          <Button
            variant="outline"
            size="sm"
            onClick={onReload}
            className="mx-auto"
          >
            {labels.tryAgain}
          </Button>
        )}
        <details className="max-w-md break-words text-xs text-muted-foreground">
          <summary className="cursor-pointer">{labels.technical}</summary>
          <p className="pt-1">{problem}</p>
        </details>
      </div>
    );
  const current =
    snapshot &&
    snapshot.revision === revision &&
    snapshot.profile === profile &&
    (!snapshot.published.proof ||
      (snapshot.files === files && snapshot.assets === assets))
      ? snapshot
      : undefined;
  const readyControl =
    current && control?.id === current.published.id ? control : undefined;
  return (
    <>
      {(usesStorage || showData) && (
        <StorageControls
          session={readyControl}
          usesStorage={usesStorage}
          onCleared={onReload}
          diagnostics={
            usesStorage && (
              <details className="mt-2 border-t pt-2">
                <summary className="w-fit cursor-pointer">
                  {labels.diagnostics}
                </summary>
                <label className="mt-2 flex flex-wrap items-center gap-2">
                  {labels.profile}
                  <select
                    className="rounded-md border bg-background px-2 py-1 focus-visible:ring-2 focus-visible:ring-ring"
                    value={profile}
                    onChange={(event) => {
                      const next = event.target.value === "B" ? "B" : "A";
                      sessionStorage.setItem("slapps-test-profile", next);
                      setProfile(next);
                    }}
                  >
                    <option value="A">{labels.profileA}</option>
                    <option value="B">{labels.profileB}</option>
                  </select>
                </label>
                <p className="mt-1 text-xs text-muted-foreground">
                  {labels.profileHelp}
                </p>
              </details>
            )
          }
        />
      )}
      {current ? (
        <StaticFrame
          key={current.published.id}
          {...current.published}
          app={app}
          profile={profile}
          viewer={viewer}
          onControl={onControl}
        />
      ) : (
        <p
          role="status"
          className="grid min-h-0 flex-1 place-content-center p-4 text-sm text-muted-foreground"
        >
          {labels.loading}
        </p>
      )}
    </>
  );
}
