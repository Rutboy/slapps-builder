import { afterEach, describe, expect, it, vi } from "vitest";

const { streamTextMock } = vi.hoisted(() => ({
  streamTextMock: vi.fn(),
}));

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return { ...actual, streamText: streamTextMock };
});

import { WebAppGenerator } from "./generator";

function streamParts(parts: readonly unknown[]) {
  return {
    stream: (async function* () {
      for (const part of parts) yield part;
    })(),
  };
}

function createGenerator(
  overrides: Partial<ConstructorParameters<typeof WebAppGenerator>[0]> = {},
  events: ConstructorParameters<typeof WebAppGenerator>[1] = {},
) {
  return new WebAppGenerator(
    {
      apiBaseUrl: "https://example.test/v1",
      apiKey: "test",
      model: "test",
      initialFiles: { "index.html": "<p>Example</p>" },
      stream: true,
      retryDelay: 0,
      maxRetries: 1,
      ...overrides,
    },
    events,
  );
}

afterEach(() => {
  streamTextMock.mockReset();
  vi.restoreAllMocks();
});

describe("WebAppGenerator operation budget", () => {
  it("sends the persistence contract and warns about sandbox storage in file results", async () => {
    const source = `try { sessionStorage.setItem("progress", "1"); } catch {}`;
    const help = `const help = "window.localStorage.getItem('progress')";`;
    streamTextMock
      .mockReturnValueOnce(
        streamParts([
          {
            type: "tool-call",
            toolCallId: "write-progress",
            toolName: "write_file",
            input: { path: "progress.js", content: source },
          },
          {
            type: "tool-call",
            toolCallId: "write-help",
            toolName: "write_file",
            input: { path: "help.js", content: help },
          },
          { type: "finish", finishReason: "tool-calls" },
        ]),
      )
      .mockReturnValueOnce(streamParts([{ type: "finish", finishReason: "stop" }]));

    const result = await createGenerator().generate(
      "Continue the game where I left off.",
    );
    const { instructions } = streamTextMock.mock.calls[0][0];
    expect(instructions).toContain("./vendor/slapps-sdk/0.1.0/slapps.js");
    expect(instructions).toContain("before enabling");
    expect(instructions).toContain("failed read");
    expect(instructions).toContain("no cross-launch storage");
    const tools = result.messages.filter(({ role }) => role === "tool");
    expect(tools[0].content).toMatch(/Warning:.*sessionStorage.*sandbox/i);
    expect(tools[0].toolOutput?.isError).toBeFalsy();
    expect(tools[1].content).not.toContain("Warning:");
    expect(result.files).toMatchObject({ "progress.js": source, "help.js": help });
    expect(streamTextMock).toHaveBeenCalledTimes(2);
  });

  it("uses a finite default without a final-iteration instruction", async () => {
    let requests = 0;
    streamTextMock.mockImplementation(() => {
      requests += 1;
      return requests <= 35
        ? streamParts([
            {
              type: "tool-call",
              toolCallId: `read-${requests}`,
              toolName: "list_files",
              input: {},
            },
            {
              type: "finish",
              finishReason: "tool-calls",
              totalUsage: { outputTokens: 3 },
            },
          ])
        : streamParts([{ type: "text-delta", text: "All work finished." }]);
    });

    const result = await createGenerator({}).generate("Inspect every module");

    expect(result).toMatchObject({
      text: "",
      aborted: false,
      maxIterationsReached: true,
      usage: {
        modelCalls: 20,
        toolCalls: 20,
        inputTokens: "unknown",
        outputTokens: 60,
      },
    });
    expect(
      result.messages.filter((message) => message.role === "tool"),
    ).toHaveLength(20);
    expect(streamTextMock).toHaveBeenCalledTimes(20);
    const signals = new Set(
      streamTextMock.mock.calls.map(([request]) => request.abortSignal),
    );
    expect(signals.size).toBe(1);
    expect(
      streamTextMock.mock.calls.every(
        ([request]) => !request.instructions.includes("Final iteration"),
      ),
    ).toBe(true);
  });

  it("finishes tool history when a tool group exceeds its budget", async () => {
    streamTextMock.mockReturnValue(
      streamParts([
        {
          type: "tool-call",
          toolCallId: "one",
          toolName: "list_files",
          input: {},
        },
        {
          type: "tool-call",
          toolCallId: "two",
          toolName: "write_file",
          input: { path: "late.txt", content: "late" },
        },
      ]),
    );
    const result = await createGenerator({ maxToolCalls: 1 }).generate(
      "Inspect",
    );
    expect(result.termination).toBe("tool_limit");
    expect(result.usage?.toolCalls).toBe(1);
    expect(result.files).not.toHaveProperty("late.txt");
    expect(
      result.messages
        .filter(({ role }) => role === "tool")
        .map(({ tool_call_id }) => tool_call_id),
    ).toEqual(["one", "two"]);
  });

  it("stops a series of malformed or failing file calls", async () => {
    streamTextMock.mockImplementation(() =>
      streamParts([
        {
          type: "tool-call",
          toolCallId: String(streamTextMock.mock.calls.length),
          toolName: "read_files",
          input: { paths: ["missing.js"] },
        },
      ]),
    );
    const result = await createGenerator().generate("Inspect the missing file");
    expect(result.termination).toBe("repeated_tool_error");
    expect(result.usage).toMatchObject({ modelCalls: 3, toolCalls: 3 });
  });

  it("aborts an in-flight stream at the operation deadline", async () => {
    streamTextMock.mockImplementation(({ abortSignal }) => ({
      stream: (async function* () {
        await new Promise<void>((resolve) =>
          abortSignal.addEventListener("abort", resolve, { once: true }),
        );
        yield { type: "abort" };
      })(),
    }));
    const result = await createGenerator({ maxDurationMs: 20 }).generate(
      "Inspect",
    );
    expect(result.termination).toBe("deadline");
    expect(streamTextMock.mock.calls[0][0].abortSignal.aborted).toBe(true);
  });

  it("records provider token details and treats a truncated response as incomplete", async () => {
    streamTextMock.mockReturnValue(
      streamParts([
        {
          type: "finish",
          finishReason: "length",
          totalUsage: {
            inputTokens: 100,
            outputTokens: 55,
            inputTokenDetails: { cacheReadTokens: 0 },
            outputTokenDetails: { reasoningTokens: 20 },
          },
        },
      ]),
    );
    const result = await createGenerator().generate("Build");
    expect(result.termination).toBe("output_limit");
    expect(result.usage).toMatchObject({
      inputTokens: 100,
      outputTokens: 55,
      cachedTokens: 0,
      reasoningTokens: 20,
      finishReason: "length",
    });
  });

  it("shares the model budget with retries and late user updates", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    streamTextMock
      .mockReturnValueOnce(
        streamParts([{ type: "error", error: new Error("failed to fetch") }]),
      )
      .mockReturnValueOnce(streamParts([{ type: "text-delta", text: "Done" }]));
    const generator = createGenerator({ maxIterations: 2 });
    const result = await generator.generate("Initial request");
    expect(result.usage).toMatchObject({ modelCalls: 2, retries: 1 });
    const late = await generator.generate("One more detail", undefined, true);
    expect(late.termination).toBe("model_limit");
    expect(late.usage).toMatchObject({ modelCalls: 2, retries: 1 });
  });

  it("stops after two repairs and never promotes diagnosis to system instructions", async () => {
    const verifyFiles = vi.fn(async () => [
      "Missing test.js",
      "api_key=synthetic-secret",
    ]);
    streamTextMock.mockImplementation(() =>
      streamParts([{ type: "text-delta", text: "Done" }]),
    );
    const result = await createGenerator({ verifyFiles }).generate("Build");
    expect(verifyFiles).toHaveBeenCalledTimes(3);
    expect(result.usage).toMatchObject({
      termination: "verification_failed",
      repairs: 2,
      modelCalls: 3,
      verification: "failed",
    });
    expect(streamTextMock.mock.calls[1][0].instructions).not.toContain(
      "Missing test.js",
    );
    expect(JSON.stringify(streamTextMock.mock.calls[1][0].messages)).toContain(
      "Missing test.js",
    );
  });

  it("ignores verification that resolves after cancellation", async () => {
    let finish!: (findings: string[]) => void;
    const verifyFiles = vi.fn(
      () =>
        new Promise<string[]>((resolve) => {
          finish = resolve;
        }),
    );
    streamTextMock.mockReturnValue(
      streamParts([{ type: "text-delta", text: "Done" }]),
    );
    const generator = createGenerator({ verifyFiles });
    const run = generator.generate("Build");
    await vi.waitFor(() => expect(verifyFiles).toHaveBeenCalled());
    generator.abort();
    finish(["Missing test.js"]);
    expect((await run).usage).toMatchObject({
      termination: "cancelled",
      repairs: 0,
    });
    expect(streamTextMock).toHaveBeenCalledOnce();
  });

  it("rechecks the files written by a targeted repair", async () => {
    const verifyFiles = vi.fn(async (files: Record<string, string>) =>
      files["repair.js"] ? [] : ["Missing repair.js"],
    );
    streamTextMock
      .mockReturnValueOnce(
        streamParts([{ type: "text-delta", text: "Initial result" }]),
      )
      .mockReturnValueOnce(
        streamParts([
          {
            type: "tool-call",
            toolCallId: "repair",
            toolName: "write_file",
            input: { path: "repair.js", content: "const repaired = true;" },
          },
        ]),
      )
      .mockReturnValueOnce(
        streamParts([{ type: "text-delta", text: "Updated" }]),
      );
    const result = await createGenerator({ verifyFiles }).generate("Build");
    expect(result.files["repair.js"]).toBe("const repaired = true;");
    expect(result.usage).toMatchObject({
      termination: "model_finished",
      repairs: 1,
      modelCalls: 3,
      verification: "passed",
    });
    expect(verifyFiles).toHaveBeenCalledTimes(2);
  });

  it("honors an explicit iteration budget without injecting a stop instruction", async () => {
    streamTextMock.mockImplementation(() =>
      streamParts([
        {
          type: "tool-call",
          toolCallId: `read-${streamTextMock.mock.calls.length}`,
          toolName: "list_files",
          input: {},
        },
      ]),
    );
    const result = await createGenerator({
      maxIterations: 2,
    }).generate("Inspect modules with an explicit budget");

    expect(result.maxIterationsReached).toBe(true);
    expect(streamTextMock).toHaveBeenCalledTimes(2);
    expect(
      streamTextMock.mock.calls.every(
        ([request]) => !request.instructions.includes("Final iteration"),
      ),
    ).toBe(true);
  });

  it("keeps a Stop at the tool-result boundary across provider requests", async () => {
    streamTextMock
      .mockReturnValueOnce(
        streamParts([
          {
            type: "tool-call",
            toolCallId: "read-1",
            toolName: "list_files",
            input: {},
          },
        ]),
      )
      .mockImplementation(() =>
        streamParts([{ type: "text-delta", text: "A new turn." }]),
      );
    const generator = createGenerator(
      {},
      { onToolResult: () => generator.abort() },
    );

    const stopped = await generator.generate("Inspect the project");

    expect(stopped.aborted).toBe(true);
    expect(
      stopped.messages.filter((message) => message.role === "tool"),
    ).toHaveLength(1);
    expect(streamTextMock).toHaveBeenCalledOnce();
    const stoppedSignal = streamTextMock.mock.calls[0][0].abortSignal;
    expect(stoppedSignal.aborted).toBe(true);

    const next = await generator.generate("Continue");
    expect(next).toMatchObject({ aborted: false, text: "A new turn." });
    expect(streamTextMock.mock.calls[1][0].abortSignal).not.toBe(stoppedSignal);
  });

  it("does not send a retry when Stop is requested by the retry callback", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    streamTextMock
      .mockReturnValueOnce(
        streamParts([
          {
            type: "error",
            error: Object.assign(new Error("unavailable"), {
              isRetryable: true,
            }),
          },
        ]),
      )
      .mockReturnValueOnce(
        streamParts([{ type: "text-delta", text: "Unexpected retry" }]),
      );
    const generator = createGenerator({}, { onRetry: () => generator.abort() });

    const result = await generator.generate("Build it");

    expect(result.aborted).toBe(true);
    expect(streamTextMock).toHaveBeenCalledOnce();
  });
});

describe("WebAppGenerator streaming failures", () => {
  it("fails after three total attempts by default without SDK retry multiplication", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const onRetry = vi.fn();
    streamTextMock.mockImplementation(() =>
      streamParts([
        {
          type: "error",
          error: Object.assign(new Error("Request timed out"), {
            name: "TimeoutError",
            isRetryable: true,
          }),
        },
      ]),
    );

    await expect(
      createGenerator({ maxRetries: undefined }, { onRetry }).generate(
        "Build it",
      ),
    ).rejects.toThrow("Request timed out");

    expect(streamTextMock).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(
      streamTextMock.mock.calls.every(([request]) => request.maxRetries === 0),
    ).toBe(true);
  });

  it("accepts a successful third attempt after two request timeouts", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const timedOut = () =>
      streamParts([
        {
          type: "error",
          error: Object.assign(new Error("Request timed out"), {
            name: "TimeoutError",
            isRetryable: true,
          }),
        },
      ]);
    streamTextMock
      .mockImplementationOnce(timedOut)
      .mockImplementationOnce(timedOut)
      .mockReturnValueOnce(
        streamParts([{ type: "text-delta", text: "Recovered" }]),
      );

    const result = await createGenerator({ maxRetries: undefined }).generate(
      "Build it",
    );

    expect(result).toMatchObject({ text: "Recovered", aborted: false });
    expect(streamTextMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry an aborted stream", async () => {
    const onRetry = vi.fn();
    streamTextMock.mockReturnValueOnce(
      streamParts([{ type: "abort", reason: "user stopped" }]),
    );

    const result = await createGenerator({}, { onRetry }).generate("Build it");

    expect(result.aborted).toBe(true);
    expect(onRetry).not.toHaveBeenCalled();
    expect(streamTextMock).toHaveBeenCalledOnce();
  });

  it("surfaces a non-retryable 4xx stream error immediately", async () => {
    const onRetry = vi.fn();
    streamTextMock.mockReturnValueOnce(
      streamParts([
        {
          type: "error",
          error: Object.assign(new Error("invalid request"), {
            statusCode: 400,
            isRetryable: false,
          }),
        },
      ]),
    );

    await expect(
      createGenerator({}, { onRetry }).generate("Build it"),
    ).rejects.toThrow("invalid request");
    expect(onRetry).not.toHaveBeenCalled();
    expect(streamTextMock).toHaveBeenCalledOnce();
  });
});

describe("WebAppGenerator running user instructions", () => {
  it("delivers only after the complete tool group and preserves the active signal", async () => {
    let queued = false;
    const completed: string[] = [];
    const commit = vi.fn(() => {
      expect(completed).toEqual(["first", "second"]);
      return true;
    });
    const prepare = vi.fn(async () => {
      if (!queued) return null;
      queued = false;
      return {
        instructions: [
          {
            id: "update-1",
            message: {
              role: "user" as const,
              content: "Use blue",
              metadata: { instructionId: "update-1" },
            },
            attachments: [],
          },
        ],
        commit,
        fail: vi.fn(),
      };
    });
    streamTextMock
      .mockReturnValueOnce(
        streamParts([
          {
            type: "tool-call",
            toolCallId: "first",
            toolName: "list_files",
            input: {},
          },
          {
            type: "tool-call",
            toolCallId: "second",
            toolName: "list_files",
            input: {},
          },
        ]),
      )
      .mockReturnValueOnce(
        streamParts([{ type: "text-delta", text: "Updated" }]),
      );
    const result = await createGenerator(
      {
        userInstructions: { prepare },
      },
      {
        onToolResult: (_name, _args, _result, id) => {
          completed.push(id);
          queued = true;
        },
      },
    ).generate("Build it");
    expect(result.messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "tool",
      "user",
      "assistant",
    ]);
    expect(result.messages[4].metadata?.instructionId).toBe("update-1");
    expect(commit).toHaveBeenCalledOnce();
    expect(streamTextMock.mock.calls[0][0].abortSignal).toBe(
      streamTextMock.mock.calls[1][0].abortSignal,
    );
    expect(streamTextMock.mock.calls[0][0].abortSignal.aborted).toBe(false);
  });

  it("continues after a text-only response when a new instruction arrived", async () => {
    let queued = false;
    let sent = false;
    const onComplete = vi.fn();
    streamTextMock
      .mockReturnValueOnce(streamParts([{ type: "text-delta", text: "First" }]))
      .mockReturnValueOnce(
        streamParts([{ type: "text-delta", text: "Second" }]),
      );
    const result = await createGenerator(
      {
        userInstructions: {
          prepare: async () => {
            if (!queued || sent) return null;
            sent = true;
            return {
              instructions: [
                {
                  id: "u",
                  message: { role: "user", content: "Add footer" },
                  attachments: [],
                },
              ],
              commit: () => true,
              fail: vi.fn(),
            };
          },
        },
      },
      {
        onText: () => {
          queued = true;
        },
        onComplete,
      },
    ).generate("Build");
    expect(result.text).toBe("FirstSecond");
    expect(onComplete).toHaveBeenCalledOnce();
    expect(streamTextMock).toHaveBeenCalledTimes(2);
  });

  it("rejects a stale instruction commit without another provider request", async () => {
    const instance = createGenerator({
      userInstructions: {
        prepare: async () => ({
          instructions: [
            {
              id: "stale",
              message: { role: "user", content: "Stale" },
              attachments: [],
            },
          ],
          commit: () => false,
          fail: vi.fn(),
        }),
      },
    });
    const result = await instance.generate("Build");
    expect(result.aborted).toBe(true);
    expect(streamTextMock).not.toHaveBeenCalled();
    expect(result.messages).toHaveLength(1);
  });
});

it("keeps a retry snapshot fixed until the request succeeds, then receives the queued instruction", async () => {
  let queued = false;
  const prepare = vi.fn(async () => {
    if (!queued) return null;
    queued = false;
    return {
      instructions: [
        {
          id: "retry-update",
          message: { role: "user" as const, content: "Also add navigation" },
          attachments: [],
        },
      ],
      commit: () => true,
      fail: vi.fn(),
    };
  });
  streamTextMock
    .mockReturnValueOnce(
      streamParts([
        {
          type: "error",
          error: Object.assign(new Error("Timed out"), { isRetryable: true }),
        },
      ]),
    )
    .mockReturnValueOnce(
      streamParts([{ type: "text-delta", text: "Original result" }]),
    )
    .mockReturnValueOnce(
      streamParts([{ type: "text-delta", text: "Navigation added" }]),
    );
  await createGenerator(
    { userInstructions: { prepare } },
    {
      onRetry: () => {
        queued = true;
      },
    },
  ).generate("Build");
  expect(streamTextMock).toHaveBeenCalledTimes(3);
  const requests = streamTextMock.mock.calls.map(([request]) =>
    JSON.stringify(request.messages),
  );
  expect(requests[0]).toBe(requests[1]);
  expect(requests[1]).not.toContain("Also add navigation");
  expect(requests[2]).toContain("Also add navigation");
});
