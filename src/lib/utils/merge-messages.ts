import type { Message, ContentPart } from "../../types";
import type {
  MergedMessage,
  Block,
  TextBlock,
  ThinkingBlock,
  ToolBlock,
} from "../../types";
import { getT, type Translations } from "../../i18n";
/** Extract plain text from message content (string or multi-part array),
 *  excluding file attachment parts (prefixed with [File: ...]) */
function getTextContent(
  content: string | ContentPart[] | null | undefined,
): string {
  if (!content) return "";
  if (typeof content === "string") return content.trim();
  return content
    .filter(
      (p): p is Extract<ContentPart, { type: "text" }> => p.type === "text",
    )
    .filter((p) => !p.text.startsWith("[File: "))
    .map((p) => p.text)
    .join("\n")
    .trim();
}

/** Extract image URLs from multi-part content */
function getImageUrls(
  content: string | ContentPart[] | null | undefined,
): string[] {
  if (!content || typeof content === "string") return [];
  return content
    .filter(
      (p): p is Extract<ContentPart, { type: "image_url" }> =>
        p.type === "image_url",
    )
    .map((p) => p.image_url.url);
}

/** Extract file attachment info from multi-part content */
function getFileAttachments(
  content: string | ContentPart[] | null | undefined,
): Array<{ name: string; size: number; text: string }> {
  if (!content || typeof content === "string") return [];
  return content
    .filter(
      (p): p is Extract<ContentPart, { type: "text" }> => p.type === "text",
    )
    .filter((p) => p.text.startsWith("[File: "))
    .map((p) => {
      // Format: [File: name | size]\ncontent  or  [File: name]\ncontent (legacy)
      const match = /^\[File: (.+?)(?:\s*\|\s*(\d+))?\]\n([\s\S]*)$/.exec(
        p.text,
      );
      return match
        ? {
            name: match[1],
            size: match[2] ? parseInt(match[2], 10) : 0,
            text: match[3],
          }
        : null;
    })
    .filter(
      (f): f is { name: string; size: number; text: string } => f !== null,
    );
}

export function mergeMessages(
  messages: Message[],
  t: Translations = getT(),
): MergedMessage[] {
  const merged: MergedMessage[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];

    if (msg.role === "user") {
      if (
        msg.metadata?.origin === "design_review" &&
        msg.metadata.reviewJobId
      ) {
        merged.push({
          role: "user",
          blocks: [],
          id: `user-${msg.id ?? i}`,
          origin: "design_review",
          reviewJobId: msg.metadata.reviewJobId,
          reviewSummary: msg.metadata.reviewSummary,
        });
        continue;
      }
      const blocks: Block[] = [];
      const origin = msg.metadata?.origin;
      const instructionId = msg.metadata?.instructionId;
      let j = i;
      let bi = 0;
      while (
        j < messages.length &&
        messages[j].role === "user" &&
        messages[j].metadata?.origin === origin &&
        messages[j].metadata?.instructionId === instructionId
      ) {
        const text = getTextContent(messages[j].content);
        if (text) {
          blocks.push({ type: "text", content: text, id: `text-${i}-${bi++}` });
        }
        for (const url of getImageUrls(messages[j].content)) {
          blocks.push({ type: "image", url, id: `img-${i}-${bi++}` });
        }
        for (const file of getFileAttachments(messages[j].content)) {
          blocks.push({
            type: "file",
            name: file.name,
            content: file.text,
            size: file.size,
            id: `file-${i}-${bi++}`,
          });
        }
        for (const attachment of messages[j].metadata?.attachments ?? []) {
          if (attachment.type === "image") {
            blocks.push({
              type: "image",
              attachmentId: attachment.id,
              name: attachment.name,
              id: `img-${i}-${bi++}`,
            });
          } else {
            blocks.push({
              type: "file",
              name: attachment.name,
              attachmentId: attachment.id,
              mimeType: attachment.mimeType,
              size: attachment.size,
              id: `file-${i}-${bi++}`,
            });
          }
        }
        j++;
      }
      if (blocks.length > 0) {
        merged.push({
          role: "user",
          blocks,
          id: `user-${msg.id ?? i}`,
          origin,
          ...(instructionId ? { instructionId } : {}),
        });
      }
      i = j - 1;
    } else if (msg.role === "assistant") {
      const otherBlocks: Block[] = [];
      let isError = false;
      let errorKind: MergedMessage["errorKind"] | undefined;
      let errorRetryable: boolean | undefined;
      let errorStatus: number | undefined;
      let j = i;
      let bi = 0;

      while (
        j < messages.length &&
        (messages[j].role === "assistant" || messages[j].role === "tool")
      ) {
        const cur = messages[j];
        if (cur.role === "assistant") {
          if (cur.isError) {
            isError = true;
            errorKind = errorKind ?? cur.errorKind;
            errorRetryable = errorRetryable ?? cur.errorRetryable;
            errorStatus = errorStatus ?? cur.errorStatus;
          }
          if (cur.thinking) {
            otherBlocks.push({
              type: "thinking",
              content: cur.thinking,
              id: `thinking-${j}`,
            } as ThinkingBlock);
          }
          const text = getTextContent(cur.content);
          if (text) {
            otherBlocks.push({
              type: "text",
              content: text,
              id: `text-${i}-${bi++}`,
            } as TextBlock);
          }
          if (cur.tool_calls) {
            for (const tc of cur.tool_calls) {
              // Skip memory tool calls — they should be invisible to the user
              if (tc.function.name === "manage_memories") continue;

              let args: Record<string, unknown> = {};
              try {
                const parsed: unknown = JSON.parse(tc.function.arguments);
                // Failed tool calls can persist JSON null. Only objects have
                // display fields; leave the original history untouched.
                if (
                  parsed !== null &&
                  typeof parsed === "object" &&
                  !Array.isArray(parsed)
                ) {
                  args = parsed as Record<string, unknown>;
                }
              } catch {
                /* ignore */
              }
              let result = "";
              let toolOutput: Message["toolOutput"];
              for (let k = j + 1; k < messages.length; k++) {
                if (
                  messages[k].role === "tool" &&
                  messages[k].tool_call_id === tc.id
                ) {
                  result = getTextContent(messages[k].content) || "";
                  toolOutput = messages[k].toolOutput;
                  break;
                }
              }
              const isReadFiles = tc.function.name === "read_files";
              const paths: string[] | undefined =
                isReadFiles && Array.isArray(args.paths)
                  ? args.paths.filter(
                      (path): path is string => typeof path === "string",
                    )
                  : undefined;
              const toolName = tc.function.name as keyof typeof t.tool.names;

              const translatedName = t.tool.names[toolName];
              const title = translatedName ?? tc.function.name;
              otherBlocks.push({
                type: "tool",
                toolName: tc.function.name,
                title,
                path: typeof args.path === "string" ? args.path : "",
                paths,
                result,
                toolOutput,
                toolCallId: tc.id,
                rawArgs: args,
                id: `tool-${tc.id}`,
              } as ToolBlock);
              bi++;
            }
          }
        }
        j++;
      }

      const blocks = otherBlocks;

      if (blocks.length > 0) {
        merged.push({
          role: "assistant",
          blocks,
          id: `assistant-${msg.id ?? i}`,
          ...(isError ? { isError: true } : {}),
          ...(errorKind ? { errorKind } : {}),
          ...(errorRetryable !== undefined ? { errorRetryable } : {}),
          ...(errorStatus !== undefined ? { errorStatus } : {}),
        });
      }
      i = j - 1;
    }
  }

  return merged;
}

/** Return the final genuine user message when no later message is rendered in
 *  the conversation timeline. Raw internal placeholders may trail it. */
export function findWithdrawableUserMessageIndex(
  messages: Message[],
  mergedMessages: readonly MergedMessage[] = mergeMessages(messages),
): number | null {
  const lastVisible = mergedMessages.at(-1);
  if (
    !lastVisible ||
    lastVisible.role !== "user" ||
    lastVisible.origin !== undefined
  ) {
    return null;
  }

  const match = /^user-(\d+)$/.exec(lastVisible.id);
  const stableIndex = messages.findIndex(
    (message) => message.id && `user-${message.id}` === lastVisible.id,
  );
  if (!match && stableIndex < 0) return null;
  const start = stableIndex >= 0 ? stableIndex : Number.parseInt(match![1], 10);
  if (
    !Number.isSafeInteger(start) ||
    messages[start]?.role !== "user" ||
    messages[start]?.metadata?.origin
  ) {
    return null;
  }

  let end = start;
  while (
    end < messages.length &&
    messages[end].role === "user" &&
    !messages[end].metadata?.origin
  ) {
    end += 1;
  }
  return end - 1;
}
