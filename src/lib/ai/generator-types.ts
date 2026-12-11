import type { ToolResultPart } from "ai";
import type { ApiType } from "./provider";
import type {
  GenerationTermination,
  GenerationUsage,
} from "./operation-budget";
import type {
  ProjectPermissionAuthoritySnapshot,
  ProjectPermissionSession,
} from "../security/project-permission-broker";
/** Project files: path -> content */
export type ProjectFiles = Record<string, string>;

/** OpenAI multimodal content block */
export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | {
      type: "file";
      file: { data: string; mediaType: string; filename: string };
    };

export interface AttachmentRef {
  id: string;
  type: "file" | "image";
  name: string;
  mimeType: string;
  size: number;
}

export interface ResolvedAttachment extends AttachmentRef {
  content: string;
}

export interface MessageMetadata {
  instructionId?: string;
  origin?: "auto_qa" | "design_review" | "design_auto_fix";
  attachments?: AttachmentRef[];
  /** UI-only reference for an automatic Design Review activity block. */
  reviewJobId?: string;
  /** Compact fallback retained after the detailed review job is pruned. */
  reviewSummary?: {
    status:
      | "capturing"
      | "queued"
      | "running"
      | "fixing"
      | "verifying"
      | "succeeded"
      | "failed"
      | "cancelled"
      | "interrupted"
      | "deferred"
      | "superseded"
      | "unavailable";
    findingCount?: number;
    stale?: boolean;
  };
}

/** Unified output returned by custom tools. `text` is the deterministic
 * fallback and remains the compatibility surface for existing providers. */
export interface ToolExecutionOutput {
  text: string;
  isError?: boolean;
  structuredContent?: unknown;
  /** Historical Blob ownership records from earlier tool transcripts. */
  content?: Array<{
    type: string;
    id?: string;
    name?: string;
    mimeType?: string;
    size?: number;
  }>;
  /** AI SDK representation used when the active provider accepts rich tool
   * results. It is derived locally and is safe to recreate after hydration. */
  modelOutput?: ToolResultPart["output"];
}

/** Internal message format */
export interface Message {
  /** Persisted UI identity; not part of provider message payloads. */
  id?: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string | ContentPart[] | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  thinking?: string;
  /** Marks an assistant message that was synthesized locally to report an error
   *  (e.g. network failure). Consumers use this flag to render retry affordances
   *  and filter the message out of subsequent requests. */
  isError?: boolean;
  /** Structured error metadata for locally synthesized assistant errors. */
  errorKind?: StructuredGenerationErrorKind;
  errorRetryable?: boolean;
  errorStatus?: number;
  /** Rich result snapshot for tool messages. `content` remains a plain-text
   * compatibility fallback for old conversations and providers. */
  toolOutput?: ToolExecutionOutput;
  metadata?: MessageMetadata;
}

/** Tool call (OpenAI function calling format) */
export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

/** Tool definition (legacy OpenAI function calling format, kept for compatibility) */
export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
  };
}

/** File change record */
export interface FileChange {
  path: string;
  action: "created" | "modified" | "deleted";
}

/** Final return value of generate() */
export interface GenerateResult {
  files: ProjectFiles;
  messages: Message[];
  text: string;
  aborted: boolean;
  maxIterationsReached: boolean;
  termination?: GenerationTermination;
  usage?: GenerationUsage;
}

export type GeneratorRunState =
  | "idle"
  | "preparing"
  | "streaming"
  | "executingTool"
  | "waitingUser"
  | "awaitingPlanApproval"
  | "autoQa"
  | "completed"
  | "error"
  | "aborted";

export type StructuredGenerationErrorKind =
  | "auth"
  | "network"
  | "model"
  | "tool"
  | "context_length"
  | "aborted"
  | "unknown";

export interface StructuredGenerationError {
  kind: StructuredGenerationErrorKind;
  message: string;
  status?: number;
  retryable: boolean;
}

export interface GeneratorEvent {
  state: GeneratorRunState;
  at: number;
  toolName?: string;
  error?: StructuredGenerationError;
}

/** Constructor options */
export interface PreparedUserInstruction {
  id: string;
  message: Message;
  attachments: ResolvedAttachment[];
  modelPrompt?: string;
}

export interface PreparedUserInstructionBatch {
  instructions: PreparedUserInstruction[];
  /** Synchronous ownership check and canonical-history commit. */
  commit(): boolean;
  fail(reason: "failed" | "uncertain"): void;
}

export interface UserInstructionSource {
  prepare(
    backend: import("./generator").WebAppGenerator,
    signal: AbortSignal,
  ): Promise<PreparedUserInstructionBatch | null>;
}

export interface GeneratorOptions {
  userInstructions?: UserInstructionSource;
  conversationId?: string;
  apiType?: ApiType;
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  initialFiles?: ProjectFiles;
  maxIterations?: number;
  maxToolCalls?: number;
  maxDurationMs?: number;
  verifyFiles?: (
    files: ProjectFiles,
    signal: AbortSignal,
  ) => Promise<readonly string[] | null>;
  stream?: boolean;
  authorizeToolCall?: (name: string) => string | void;
  projectPermissionSession?: ProjectPermissionSession;
  onProjectPermissionAuthorityChange?: (
    authority: ProjectPermissionAuthoritySnapshot,
  ) => void;
  onProjectPermissionRequestFinished?: (callId: string, error?: string) => void;
  thinking?: boolean;
  thinkingBudget?: number;
  maxRetries?: number;
  retryDelay?: number;
}

/** Event callbacks */
export interface GeneratorEvents {
  onText?: (delta: string) => void;
  onThinking?: (delta: string) => void;
  onToolCall?: (name: string, toolCallId: string) => void;
  onToolResult?: (
    name: string,
    args: unknown,
    result: string,
    toolCallId: string,
    output?: ToolExecutionOutput,
  ) => void;
  onRepair?: () => void;
  onFileChange?: (files: ProjectFiles, changes: FileChange[]) => void;
  onComplete?: (result: GenerateResult) => void;
  onError?: (error: Error) => void;
  onRetry?: (attempt: number, maxAttempts: number, error: Error) => void;
}
