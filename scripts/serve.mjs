import { once } from "node:events";
import { createServer, preview } from "vite";
import { localPorts } from "./local-ports.mjs";
import { createStaticRuntime } from "./static-runtime.mjs";

const { builderPort, runtimePort } = localPorts();
const production = process.argv[2] === "preview";
const runtime = createStaticRuntime(
  "http://localhost:" + builderPort,
  production ? new URL("../dist/", import.meta.url) : undefined,
);
let builder;
let stopped = false;

async function stop() {
  if (stopped) return;
  stopped = true;
  const closeRuntime = new Promise((resolve) => {
    runtime.close(resolve);
    runtime.closeAllConnections();
  });
  await Promise.all([closeRuntime, builder?.close()]);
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
    builder = await preview({});
  } else {
    builder = await createServer({});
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
