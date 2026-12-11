import { tool } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { HostToolCatalog, type HostToolRecord } from "./host-tool-catalog";

const definition = tool({
  description: "Test file schema",
  inputSchema: z.object({ path: z.string() }),
});
const record: HostToolRecord = {
  name: "test_file",
  definition,
  source: "project",
  approval: "none",
  effects: ["read_project"],
  presentation: {
    name: { en: "Test file", zh: "Test file" },
    iconKey: "files",
    summarizeArguments: () => "",
  },
};

describe("HostToolCatalog", () => {
  it("compiles immutable model and authority projections from one record", () => {
    const run = new HostToolCatalog([record]).openRun({});
    expect(Object.keys(run.modelTools)).toEqual(["test_file"]);
    expect([...run.authority.names]).toEqual(["test_file"]);
    expect(Object.isFrozen(run.modelTools)).toBe(true);
    expect(Object.isFrozen(run.authority.get("test_file"))).toBe(true);
  });

  it("validates before guard, approval, implementation and state", async () => {
    const trace: string[] = [];
    const run = new HostToolCatalog([record]).openRun({
      guard: () => {
        trace.push("guard");
      },
      requestApproval: () => {
        trace.push("approval");
      },
      hostDispatcher: ({ input }) => {
        trace.push("dispatch");
        return input;
      },
      validateState: () => {
        trace.push("state");
      },
    });
    await expect(
      run.dispatch({ name: "test_file", input: { path: 2 } }),
    ).rejects.toMatchObject({ stage: "schema" });
    expect(trace).toEqual([]);
    await expect(
      run.dispatch({ name: "test_file", input: { path: "index.html" } }),
    ).resolves.toEqual({ path: "index.html" });
    expect(trace).toEqual(["guard", "approval", "dispatch", "state"]);
  });

  it("opens a new run without changing the prior snapshot", async () => {
    const catalog = new HostToolCatalog([record]);
    const old = catalog.openRun({ guard: () => "denied" });
    const next = catalog.openRun({ hostDispatcher: ({ input }) => input });
    const call = { name: "test_file", input: { path: "index.html" } };
    await expect(old.dispatch(call)).rejects.toMatchObject({ stage: "guard" });
    await expect(next.dispatch(call)).resolves.toEqual(call.input);
  });
});
