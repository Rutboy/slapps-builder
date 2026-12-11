function portFromEnvironment(name, fallback) {
  const value = process.env[name] ?? String(fallback);
  const number = Number(value);
  if (!/^\d+$/.test(value) || number < 1 || number > 65535) {
    throw new Error(name + " must be an integer port from 1 to 65535.");
  }
  return number;
}

export function localPorts() {
  const builderPort = portFromEnvironment("SLAPPS_BUILDER_PORT", 53193);
  const runtimePort = portFromEnvironment("SLAPPS_RUNTIME_PORT", 53194);
  if (builderPort === runtimePort) {
    throw new Error("Builder and Runtime require distinct ports.");
  }
  return { builderPort, runtimePort };
}
