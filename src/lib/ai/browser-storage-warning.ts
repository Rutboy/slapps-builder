import { javascriptLanguage } from "@codemirror/lang-javascript";

const browserStorage =
  /^(?:(?:window|globalThis|self)\s*\??\.\s*)?(localStorage|sessionStorage|indexedDB)$/u;

/** Direct member access in script source. This advisory does not resolve
 * aliases or determine whether the user asked for persistence. */
export function browserStorageWarning(path: string, source: string): string {
  if (
    !/\.m?js$/i.test(path) ||
    !/\b(?:localStorage|sessionStorage|indexedDB)\b/u.test(source)
  ) {
    return "";
  }

  const names = new Set<string>();
  javascriptLanguage.parser.parse(source).iterate({
    enter({ name, node }) {
      if (name !== "MemberExpression") return;
      const object = node.firstChild;
      if (!object || object.to - object.from > 64) return;
      const storage = browserStorage.exec(source.slice(object.from, object.to));
      if (storage) names.add(storage[1]);
    },
  });
  return names.size
    ? `\nWarning: ${path} uses ${[...names].join(", ")}. These browser storage APIs are unavailable in the preview sandbox. Use slapps sdk for data that must survive reopening.`
    : "";
}
