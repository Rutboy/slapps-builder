import { useLayoutEffect, useRef } from "react";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import {
  defaultHighlightStyle,
  HighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { Compartment, EditorState, Transaction } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";

const editorHighlight = HighlightStyle.define(
  defaultHighlightStyle.specs.map((style) =>
    typeof style.color === "string"
      ? {
          ...style,
          color: `color-mix(in srgb, ${style.color}, var(--foreground) 68%)`,
        }
      : style,
  ),
);

const editorTheme = EditorView.theme({
  "&": { height: "100%" },
  ".cm-scroller": { overflow: "auto" },
  ".cm-gutters": {
    backgroundColor: "var(--muted)",
    color: "var(--muted-foreground)",
  },
  ".cm-content": { caretColor: "var(--foreground)" },
});

function language(path: string) {
  if (/\.(?:html?|svg)$/i.test(path)) return html();
  if (/\.css$/i.test(path)) return css();
  if (/\.(?:m?js|json)$/i.test(path)) return javascript();
  return [];
}

export function StaticCodeEditor({
  path,
  content,
  readOnly,
  onChange,
}: {
  path: string;
  content: string;
  readOnly: boolean;
  onChange: (content: string, expectedContent: string) => boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const current = useRef({ content, readOnly, onChange });
  const editable = useRef(new Compartment());
  const canonical = useRef(content);

  useLayoutEffect(() => {
    current.current = { content, readOnly, onChange };
    const view = editor.current;
    if (!view) return;
    const effects =
      view.state.readOnly === readOnly
        ? []
        : [editable.current.reconfigure(EditorState.readOnly.of(readOnly))];
    const changes =
      canonical.current === content
        ? undefined
        : { from: 0, to: view.state.doc.length, insert: content };
    canonical.current = content;
    if (changes || effects.length)
      view.dispatch({
        changes,
        effects,
        annotations: Transaction.addToHistory.of(false),
      });
  }, [content, onChange, readOnly]);

  useLayoutEffect(() => {
    const props = current.current;
    canonical.current = props.content;
    const view = new EditorView({
      parent: host.current!,
      doc: props.content,
      extensions: [
        language(path),
        lineNumbers(),
        editorTheme,
        history(),
        syntaxHighlighting(editorHighlight),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        editable.current.of(EditorState.readOnly.of(props.readOnly)),
        EditorView.contentAttributes.of({
          "aria-label": path,
          spellcheck: "false",
        }),
        EditorView.updateListener.of((update) => {
          if (
            !update.docChanged ||
            update.transactions.some(
              (tr) => tr.annotation(Transaction.addToHistory) === false,
            )
          )
            return;
          const next = update.state.doc.toString();
          if (current.current.onChange(next, canonical.current)) {
            canonical.current = next;
          } else {
            queueMicrotask(() => {
              if (editor.current !== view || view.state.doc.toString() !== next)
                return;
              view.dispatch({
                changes: {
                  from: 0,
                  to: view.state.doc.length,
                  insert: current.current.content,
                },
                annotations: Transaction.addToHistory.of(false),
              });
            });
          }
        }),
      ],
    });
    editor.current = view;
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [path]);

  return <div ref={host} className="min-w-0 flex-1 overflow-hidden" />;
}
