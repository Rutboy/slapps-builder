const rpcVersion = 1;
const maxPayload = 256 * 1024 + 2048;
const maxInFlight = 16;

export type TestProfile = "A" | "B";

type Scope = {
  app: string;
  profile: TestProfile;
  viewer: string;
  snapshot: string;
  proof: string;
};
type StorageUsage = { bytes: number; keys: number; limit: number };
export type StorageControls = {
  usage(): Promise<StorageUsage>;
  export(): Promise<unknown>;
  clear(): Promise<unknown>;
};

class StorageApiError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

async function call<T>(
  action: string,
  body: string,
  token?: string,
  keepalive = false,
) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "X-Slapps-Local": "1",
  });
  if (token) headers.set("Authorization", "Bearer " + token);
  try {
    const response = await fetch("/__slapps_storage/" + action, {
      method: "POST",
      mode: "same-origin",
      credentials: "same-origin",
      headers,
      body,
      keepalive,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    if (!response.ok || data.ok !== true) {
      throw new StorageApiError(
        typeof data.error?.code === "string"
          ? data.error.code
          : "INTERNAL_ERROR",
      );
    }
    return data.result as T;
  } catch (error) {
    if (error instanceof StorageApiError) throw error;
    if (error instanceof DOMException && error.name === "TimeoutError")
      throw new StorageApiError("TIMEOUT");
    throw new StorageApiError("STORAGE_UNAVAILABLE");
  }
}

export function bindStorageFrame(
  iframe: HTMLIFrameElement,
  scope: Scope,
  onControl: (control: StorageControls | undefined) => void,
) {
  let generation: string | undefined;
  let attached = false;
  let released = false;
  let token: string | undefined;
  let port: MessagePort | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let inflight = 0;
  let lastId = 0;

  const send = (payload: unknown) => port?.postMessage(JSON.stringify(payload));
  function revokeToken(value: string) {
    void call("revoke", "{}", value, true).catch(() => undefined);
  }
  function revoke() {
    generation = undefined;
    clearTimeout(expiry);
    send({ type: "closed", code: "SESSION_EXPIRED" });
    port?.close();
    port = undefined;
    if (token) revokeToken(token);
    token = undefined;
    onControl(undefined);
  }
  function load() {
    revoke();
    if (attached || released) return;
    generation = crypto.randomUUID();
    iframe.contentWindow?.postMessage(
      { type: "static-runtime-storage-probe", generation },
      "*",
    );
  }

  async function rpc(data: unknown, current: string) {
    if (current !== generation || !token) return;
    if (
      typeof data !== "string" ||
      data.length > maxPayload ||
      new TextEncoder().encode(data).length > maxPayload
    ) {
      send({ type: "closed", code: "INVALID_REQUEST" });
      revoke();
      return;
    }
    let id: number;
    try {
      const message = JSON.parse(data);
      id = message?.id;
      if (
        message?.type !== "request" ||
        !Number.isSafeInteger(id) ||
        id <= lastId
      )
        throw new Error();
    } catch {
      send({ type: "closed", code: "INVALID_REQUEST" });
      revoke();
      return;
    }
    lastId = id;
    if (inflight >= maxInFlight) {
      send({
        type: "response",
        id,
        ok: false,
        error: { code: "RATE_LIMITED" },
      });
      return;
    }
    inflight++;
    try {
      const result = await call("rpc", data, token);
      if (current === generation)
        send({ type: "response", id, ok: true, result });
    } catch (error) {
      if (current !== generation) return;
      const code =
        error instanceof StorageApiError ? error.code : "INTERNAL_ERROR";
      send({ type: "response", id, ok: false, error: { code } });
      if (code === "SESSION_EXPIRED") revoke();
    } finally {
      inflight--;
    }
  }

  async function open(current: string, delivery: MessagePort) {
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = ({ data }) => {
      void rpc(data, current);
    };
    port.onmessageerror = revoke;
    port.addEventListener("close", revoke);
    delivery.postMessage({ type: "slapps:connect", version: rpcVersion }, [
      channel.port2,
    ]);
    delivery.close();
    try {
      const session = await call<{ token: string; expiresIn: number }>(
        "start",
        JSON.stringify({ ...scope, generation: current, version: rpcVersion }),
      );
      if (current !== generation) {
        revokeToken(session.token);
        return;
      }
      token = session.token;
      expiry = setTimeout(revoke, session.expiresIn);
      function manage<T>(action: string) {
        if (current !== generation || !token)
          return Promise.reject(new StorageApiError("SESSION_EXPIRED"));
        return call<T>(action, "{}", token).then((result) => {
          if (current !== generation)
            throw new StorageApiError("SESSION_EXPIRED");
          return result;
        });
      }
      onControl({
        usage: () => manage<StorageUsage>("usage"),
        export: () => manage("export"),
        clear: () => manage("clear"),
      });
      send({ type: "connected", version: rpcVersion });
    } catch (error) {
      if (current !== generation) return;
      send({
        type: "closed",
        code: error instanceof StorageApiError ? error.code : "INTERNAL_ERROR",
      });
      revoke();
    }
  }

  function receive(event: MessageEvent) {
    if (
      !generation ||
      !event.isTrusted ||
      event.source !== iframe.contentWindow ||
      event.origin !== "null"
    )
      return;
    const { type, proof, snapshot, generation: current } = event.data ?? {};
    if (
      current !== generation ||
      proof !== scope.proof ||
      snapshot !== scope.snapshot
    )
      return;
    if (type === "static-runtime-storage-hide") revoke();
    else if (
      type === "static-runtime-storage-ready" &&
      event.ports.length === 1
    ) {
      if (attached) {
        event.ports[0].close();
        return;
      }
      attached = true;
      void open(current, event.ports[0]).catch(revoke);
    }
  }

  iframe.addEventListener("load", load);
  window.addEventListener("message", receive);
  window.addEventListener("pagehide", revoke);
  return () => {
    released = true;
    iframe.removeEventListener("load", load);
    window.removeEventListener("message", receive);
    window.removeEventListener("pagehide", revoke);
    revoke();
  };
}
