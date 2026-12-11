import { describe, expect, it, vi } from "vitest";
import type { ToolSet } from "ai";
import { WebAppGenerator } from "./generator";
import { BUILTIN_TOOLS } from "./tools-schema";
import type {
  GeneratorEvents,
  GeneratorOptions,
  Message,
  ToolCall,
} from "./generator-types";
import {
  createProjectPermissionBroker,
  type ProjectPermissionAuditEvent,
  type ProjectPermissionDecision,
} from "../security/project-permission-broker";

type ToolInvoker = {
  executeTool(toolCall: ToolCall): Promise<{
    result: {
      text: string;
      isError?: boolean;
      retention?: "full" | "summary-only" | "run-only";
    };
    changes: unknown[];
    hadSideEffect: boolean;
  }>;
  ctrl: AbortController;
  runId: string;
};

type GeneratorRunHarness = ToolInvoker & {
  requestAI(
    messages: Message[],
    instructions: string,
  ): Promise<{ message: Message }>;
};

function call(
  name: string,
  args: Record<string, unknown> = {},
  id = `call-${name}`,
): ToolCall {
  return {
    id,
    type: "function",
    function: { name, arguments: JSON.stringify(args) },
  };
}

function createGenerator(
  _tools: ToolSet,
  _handler = vi.fn(),
  options: Partial<GeneratorOptions> = {},
  events: GeneratorEvents = {},
) {
  const generator = new WebAppGenerator(
    {
      apiBaseUrl: "https://example.test/v1",
      apiKey: "test",
      model: "test",
      ...options,
      initialFiles: { "index.html": "<p>Example</p>", ...options.initialFiles },
    },
    events,
  );
  (generator as unknown as ToolInvoker).ctrl = new AbortController();
  return { generator, handler: _handler };
}

function createPermissionHarness(input?: {
  decisions?: readonly ProjectPermissionDecision[];
  decide?: (
    request: Parameters<
      Parameters<typeof createProjectPermissionBroker>[0]["decision"]["decide"]
    >[0],
    signal: AbortSignal,
  ) => ProjectPermissionDecision | Promise<ProjectPermissionDecision>;
  audit?: (event: ProjectPermissionAuditEvent) => void | Promise<void>;
  bypassEnabled?: boolean;
}) {
  const queued = [...(input?.decisions ?? [])];
  const decide = vi.fn(
    input?.decide ?? (() => queued.shift() ?? ({ kind: "deny" } as const)),
  );
  const events: ProjectPermissionAuditEvent[] = [];
  const audit = vi.fn(async (event: ProjectPermissionAuditEvent) => {
    events.push(event);
    await input?.audit?.(event);
  });
  const session = createProjectPermissionBroker({
    decision: { decide },
    audit: { record: audit },
  }).openSession({
    conversationId: "conversation-a",
    policyVersion: "test-policy",
    projectRevision: 0,
    bypassEnabled: input?.bypassEnabled ?? false,
  });
  return { session, decide, audit, events };
}

describe("generator execution authorization", () => {
  it("does not prompt for ordinary ProjectFiles writes or patches", async () => {
    const permission = createPermissionHarness();
    const { generator } = createGenerator(
      {
        write_file: BUILTIN_TOOLS.write_file,
        patch_file: BUILTIN_TOOLS.patch_file,
      },
      vi.fn(),
      {
        conversationId: "conversation-a",
        initialFiles: { "src/App.js": "export const value = 1;" },
        projectPermissionSession: permission.session,
      },
    );
    const harness = generator as unknown as ToolInvoker;

    await harness.executeTool(
      call("write_file", {
        path: "src/App.js",
        content: "export const value = 2;",
      }),
    );
    await harness.executeTool(
      call("patch_file", {
        path: "src/App.js",
        patches: [{ search: "value = 2", replace: "value = 3" }],
      }),
    );

    expect(permission.decide).not.toHaveBeenCalled();
    expect(generator.getFiles()["src/App.js"]).toContain("value = 3");
  });

  it("authorizes deletion once, rotates authority, and settles the result", async () => {
    const permission = createPermissionHarness({
      decisions: [{ kind: "allow_once" }],
    });
    const authorityChanged = vi.fn();
    const { generator } = createGenerator(
      { delete_file: BUILTIN_TOOLS.delete_file },
      vi.fn(),
      {
        conversationId: "conversation-a",
        initialFiles: { "src/old.js": "old" },
        projectPermissionSession: permission.session,
        onProjectPermissionAuthorityChange: authorityChanged,
      },
    );
    const initialRunId = (generator as unknown as ToolInvoker).runId;

    const outcome = await (generator as unknown as ToolInvoker).executeTool(
      call("delete_file", { path: "src/old.js" }, "delete-once"),
    );

    expect(outcome.result.isError).not.toBe(true);
    expect(generator.getFiles()).toEqual({ "index.html": "<p>Example</p>" });
    expect(permission.decide).toHaveBeenCalledOnce();
    expect((generator as unknown as ToolInvoker).runId).not.toBe(initialRunId);
    expect(permission.session.authority().grants).toEqual([]);
    expect(authorityChanged).toHaveBeenCalled();
    expect(permission.events.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        "requested",
        "approved",
        "execution_started",
        "settled",
      ]),
    );
  });

  it("reuses a denial only within the same generation run", async () => {
    const permission = createPermissionHarness({
      decisions: [{ kind: "deny" }],
    });
    const { generator } = createGenerator(
      { delete_file: BUILTIN_TOOLS.delete_file },
      vi.fn(),
      {
        conversationId: "conversation-a",
        initialFiles: { "src/old.js": "old" },
        projectPermissionSession: permission.session,
      },
    );
    const harness = generator as unknown as ToolInvoker;

    const first = await harness.executeTool(
      call("delete_file", { path: "src/old.js" }, "denied-1"),
    );
    const second = await harness.executeTool(
      call("delete_file", { path: "src/old.js" }, "denied-2"),
    );

    expect(first.result.text).toContain("permission_denied");
    expect(second.result.text).toContain("permission_denied");
    expect(permission.decide).toHaveBeenCalledOnce();
    expect(generator.getFiles()["src/old.js"]).toBe("old");
  });

  it("reuses session scope for the same operation but not another operation", async () => {
    const permission = createPermissionHarness({
      decisions: [
        { kind: "allow_session", scope: { kind: "project" } },
        { kind: "allow_once" },
      ],
    });
    const { generator } = createGenerator(
      {
        delete_file: BUILTIN_TOOLS.delete_file,
        rename_file: BUILTIN_TOOLS.rename_file,
      },
      vi.fn(),
      {
        conversationId: "conversation-a",
        initialFiles: {
          "src/a.js": "a",
          "src/b.js": "b",
          "src/c.js": "c",
        },
        projectPermissionSession: permission.session,
      },
    );
    const harness = generator as unknown as ToolInvoker;

    await harness.executeTool(
      call("delete_file", { path: "src/a.js" }, "delete-a"),
    );
    await harness.executeTool(
      call("delete_file", { path: "src/b.js" }, "delete-b"),
    );
    await harness.executeTool(
      call(
        "rename_file",
        { old_path: "src/c.js", new_path: "src/d.js" },
        "move-c",
      ),
    );

    expect(permission.decide).toHaveBeenCalledTimes(2);
    expect(permission.decide.mock.calls[0][0].operation).toBe("delete");
    expect(permission.decide.mock.calls[1][0].operation).toBe("move");
    expect(generator.getFiles()).toEqual({
      "index.html": "<p>Example</p>",
      "src/d.js": "c",
    });
  });

  it("keeps files unchanged when required approval audit cannot be persisted", async () => {
    const permission = createPermissionHarness({
      decisions: [{ kind: "allow_once" }],
      audit: (event) => {
        if (event.type === "execution_started") {
          throw new Error("audit storage unavailable");
        }
      },
    });
    const { generator } = createGenerator(
      { delete_file: BUILTIN_TOOLS.delete_file },
      vi.fn(),
      {
        conversationId: "conversation-a",
        initialFiles: { "src/old.js": "old" },
        projectPermissionSession: permission.session,
      },
    );
    const initialRunId = (generator as unknown as ToolInvoker).runId;

    const outcome = await (generator as unknown as ToolInvoker).executeTool(
      call("delete_file", { path: "src/old.js" }, "audit-failed"),
    );

    expect(outcome.result.text).toContain("permission_audit_unavailable");
    expect(generator.getFiles()["src/old.js"]).toBe("old");
    expect((generator as unknown as ToolInvoker).runId).not.toBe(initialRunId);
  });

  it("cancels a pending permission request when project state changes", async () => {
    let resolveDecision!: (decision: ProjectPermissionDecision) => void;
    const decision = new Promise<ProjectPermissionDecision>((resolve) => {
      resolveDecision = resolve;
    });
    const permission = createPermissionHarness({ decide: () => decision });
    const { generator } = createGenerator(
      { delete_file: BUILTIN_TOOLS.delete_file },
      vi.fn(),
      {
        conversationId: "conversation-a",
        initialFiles: { "src/old.js": "old" },
        projectPermissionSession: permission.session,
      },
    );
    const authorization = (generator as unknown as ToolInvoker).executeTool(
      call("delete_file", { path: "src/old.js" }, "stale-delete"),
    );
    await vi.waitFor(() => expect(permission.decide).toHaveBeenCalledOnce());
    generator.setFiles({ "src/new.js": "new" });

    const outcome = await authorization;
    expect(outcome.result.text).toContain("permission_stale");
    expect(generator.getFiles()).toEqual({ "src/new.js": "new" });
    resolveDecision({ kind: "allow_once" });
  });

  it("aborts a pending permission request and revokes grants on Stop", async () => {
    const permission = createPermissionHarness({
      decide: () => new Promise<ProjectPermissionDecision>(() => undefined),
    });
    const { generator } = createGenerator(
      { delete_file: BUILTIN_TOOLS.delete_file },
      vi.fn(),
      {
        conversationId: "conversation-a",
        initialFiles: { "src/old.js": "old" },
        projectPermissionSession: permission.session,
      },
    );
    const authorization = (generator as unknown as ToolInvoker).executeTool(
      call("delete_file", { path: "src/old.js" }, "stopped-delete"),
    );
    await vi.waitFor(() => expect(permission.decide).toHaveBeenCalledOnce());

    generator.abort();

    await expect(authorization).rejects.toMatchObject({ name: "AbortError" });
    expect(permission.session.authority().grants).toEqual([]);
    expect(generator.getFiles()["src/old.js"]).toBe("old");
  });

  it("rejects a forged tool call that is absent from the current run schema", async () => {
    const { generator, handler } = createGenerator({
      list_files: BUILTIN_TOOLS.list_files,
    });

    const outcome = await (generator as unknown as ToolInvoker).executeTool(
      call("mcp__hidden__dangerous"),
    );

    expect(outcome.result.isError).toBe(true);
    expect(outcome.result.text).toContain("not authorized");
    expect(handler).not.toHaveBeenCalled();
  });

  it("enforces a run-local write authorization hook before mutation", async () => {
    const authorizeToolCall = vi.fn((name: string) =>
      name === "write_file" ? "Write denied by the host." : undefined,
    );
    const { generator } = createGenerator(
      { write_file: BUILTIN_TOOLS.write_file },
      vi.fn(),
      { authorizeToolCall },
    );

    const outcome = await (generator as unknown as ToolInvoker).executeTool(
      call("write_file", { path: "src/App.js", content: "changed" }),
    );

    expect(outcome.result.isError).toBe(true);
    expect(outcome.result.text).toContain("Write denied by the host");
    expect(generator.getFiles()).toEqual({ "index.html": "<p>Example</p>" });
    expect(authorizeToolCall).toHaveBeenCalledOnce();
    expect(outcome.hadSideEffect).toBe(false);
  });

  it("discards sibling calls after interactive permission rotates authority", async () => {
    const permission = createPermissionHarness({
      decisions: [{ kind: "allow_once" }],
    });
    const { generator } = createGenerator(
      {
        delete_file: BUILTIN_TOOLS.delete_file,
        write_file: BUILTIN_TOOLS.write_file,
      },
      vi.fn(),
      {
        conversationId: "conversation-a",
        initialFiles: { "src/old.js": "old" },
        projectPermissionSession: permission.session,
      },
    );
    const harness = generator as unknown as GeneratorRunHarness;
    const request = vi.spyOn(harness, "requestAI");
    request
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            call("delete_file", { path: "src/old.js" }, "approved-delete"),
            call(
              "write_file",
              { path: "src/result.js", content: "stale" },
              "stale-sibling",
            ),
          ],
        },
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            call(
              "write_file",
              { path: "src/result.js", content: "fresh" },
              "fresh-write",
            ),
          ],
        },
      })
      .mockResolvedValueOnce({
        message: { role: "assistant", content: "Done" },
      });

    const result = await generator.generate("Replace the obsolete file");

    expect(request).toHaveBeenCalledTimes(3);
    expect(result.files).toEqual({
      "index.html": "<p>Example</p>",
      "src/result.js": "fresh",
    });
    expect(
      result.messages.find(
        (message) =>
          message.role === "tool" && message.tool_call_id === "stale-sibling",
      )?.content,
    ).toContain("ProjectFiles permission changed");
  });

  it("keeps a session grant across naturally completed user generations", async () => {
    const permission = createPermissionHarness({
      decisions: [{ kind: "allow_session", scope: { kind: "project" } }],
    });
    const { generator } = createGenerator(
      { delete_file: BUILTIN_TOOLS.delete_file },
      vi.fn(),
      {
        conversationId: "conversation-a",
        initialFiles: { "src/a.js": "a", "src/b.js": "b" },
        projectPermissionSession: permission.session,
      },
    );
    const harness = generator as unknown as GeneratorRunHarness;
    vi.spyOn(harness, "requestAI")
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            call("delete_file", { path: "src/a.js" }, "delete-a-first-run"),
          ],
        },
      })
      .mockResolvedValueOnce({
        message: { role: "assistant", content: "First done" },
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            call("delete_file", { path: "src/b.js" }, "delete-b-second-run"),
          ],
        },
      })
      .mockResolvedValueOnce({
        message: { role: "assistant", content: "Second done" },
      });

    await generator.generate("Delete the first obsolete file");
    await generator.generate("Delete the second obsolete file");

    expect(permission.decide).toHaveBeenCalledOnce();
    expect(permission.session.authority().grants).toHaveLength(1);
    expect(generator.getFiles()).toEqual({ "index.html": "<p>Example</p>" });
  });
});
