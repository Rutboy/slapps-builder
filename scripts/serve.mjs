import { once } from "node:events";
import { existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, preview } from "vite";
import { localPorts } from "./local-ports.mjs";
import { createStaticRuntime } from "./static-runtime.mjs";
import { createStorageApi } from "./storage-api.mjs";
import { openStorage } from "./storage-db.mjs";
import { readDevelopmentSdk } from "./sdk-artifact.mjs";

const { builderPort, runtimePort } = localPorts();
const production = process.argv[2] === "preview";
const builderOrigin = "http://localhost:" + builderPort;
const developmentDirectory = process.env.SLAPPS_SDK_DEV_DIR;
if (production && developmentDirectory)
  throw new Error("Local SDK override is only available in development.");
const localSdk = developmentDirectory
  ? await readDevelopmentSdk(developmentDirectory)
  : undefined;
if (localSdk)
  console.log(
    "Static Runtime is using a local SDK development build. ZIP keeps the pinned public version.",
  );
const runtime = createStaticRuntime(
  builderOrigin,
  production ? new URL("../dist/", import.meta.url) : undefined,
  localSdk,
);
const root = fileURLToPath(new URL("../", import.meta.url));

function within(directory, parent) {
  const difference = relative(parent, directory);
  return (
    difference === "" ||
    (difference !== ".." &&
      !difference.startsWith(".." + sep) &&
      !isAbsolute(difference))
  );
}

function storageDatabase() {
  const directory = resolve(
    root,
    process.env.SLAPPS_STORAGE_DIR || ".slapps-data",
  );
  const publicRoots = ["public", "dist"].map((name) => resolve(root, name));
  if (publicRoots.some((parent) => within(directory, parent)))
    throw new Error();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const canonical = realpathSync(directory);
  if (publicRoots.some((parent) => within(canonical, parent)))
    throw new Error();
  const database = resolve(canonical, "storage.sqlite");
  if (existsSync(database) && !lstatSync(database).isFile()) throw new Error();
  return openStorage(database);
}

let storage;
try {
  storage = storageDatabase();
} catch {
  console.warn("Local managed storage could not open its SQLite database.");
}
const storageApi = createStorageApi({
  builderOrigin,
  storage,
  canStart: runtime.canStartStorage,
  claim: runtime.claimStorageSnapshot,
});
const storagePlugin = {
  name: "slapps-managed-storage",
  configureServer(server) {
    server.middlewares.use(storageApi.middleware);
  },
  configurePreviewServer(server) {
    server.middlewares.use(storageApi.middleware);
  },
};
let builder;
let stopped = false;

async function stop() {
  if (stopped) return;
  stopped = true;
  storageApi.close();
  const closeRuntime = new Promise((resolve) => {
    runtime.close(resolve);
    runtime.closeAllConnections();
  });
  await Promise.all([closeRuntime, builder?.close()]);
  storage?.close();
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    void stop().catch((error) => {
      process.exitCode = 1;
      console.error(error.message);
    });
  });
}

try {
  runtime.listen(runtimePort, "127.0.0.1");
  await once(runtime, "listening");
  if (production) {
    builder = await preview({ plugins: [storagePlugin] });
  } else {
    builder = await createServer({ plugins: [storagePlugin] });
    if (!stopped) await builder.listen();
  }
  if (stopped) {
    await builder.close();
  } else {
    builder.printUrls();
    console.log("Static Runtime at http://127.0.0.1:" + runtimePort);
  }
} catch (error) {
  if (!stopped) {
    const message =
      error.code === "EADDRINUSE"
        ? "Runtime port " + runtimePort + " is already in use."
        : error.message;
    console.error("Could not start slapps builder. " + message);
    process.exitCode = 1;
    await stop();
  }
}
