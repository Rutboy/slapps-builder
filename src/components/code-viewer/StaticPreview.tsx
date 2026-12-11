import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
import { useT } from "../../i18n";

function StaticFrame({
  url,
  id,
  proof,
  localSdk,
  app,
  profile,
  viewer,
}: PublishedSnapshot & { app: string; profile: TestProfile; viewer: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { storage: labels } = useT();
  const [errors, setErrors] = useState<string[]>([]);
  const [controls, setControls] = useState<Controls>();
  useLayoutEffect(() => {
    if (!proof || !frame.current) return;
    return bindStorageFrame(
      frame.current,
      { app, profile, viewer, snapshot: id, proof },
      setControls,
    );
  }, [app, id, profile, proof, viewer]);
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
      {controls && <StorageControls controls={controls} />}
      <iframe
        ref={frame}
        title="Static preview"
        className="min-h-0 w-full flex-1 border-0 bg-white"
        src={url}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
      />
      {errors.length > 0 && (
        <div
          role="log"
          aria-label="JavaScript errors"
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
}: {
  app: string;
  files: ProjectFiles;
  assets: ProjectAssets;
  revision: number;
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
      <p role="alert" className="p-4 text-sm text-destructive">
        {problem}
      </p>
    );
  const current =
    snapshot &&
    (!snapshot.published.proof ||
      (snapshot.profile === profile &&
        snapshot.files === files &&
        snapshot.assets === assets &&
        snapshot.revision === revision))
      ? snapshot
      : undefined;
  return (
    <>
      {usesStorage && (
        <label className="flex shrink-0 items-center gap-2 border-b px-3 py-1 text-sm">
          {labels.profile}
          <select
            className="rounded border bg-background px-2 py-1"
            value={profile}
            onChange={(event) => {
              const next = event.target.value === "B" ? "B" : "A";
              sessionStorage.setItem("slapps-test-profile", next);
              setProfile(next);
            }}
          >
            <option value="A">Test User A</option>
            <option value="B">Test User B</option>
          </select>
        </label>
      )}
      {current ? (
        <StaticFrame
          key={current.published.id}
          {...current.published}
          app={app}
          profile={profile}
          viewer={viewer}
        />
      ) : (
        <p role="status" className="p-4 text-sm">
          Preparing static preview…
        </p>
      )}
    </>
  );
}
