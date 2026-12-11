const maxTitleLength = 80;
const placeholders = new Set([
  "__new_app__",
  "document",
  "new app",
  "static app",
  "untitled",
  "новое приложение",
  "新应用",
]);

function normalizeTitle(value: string | null | undefined): string | undefined {
  const title = value
    ?.normalize("NFC")
    .replace(/\s+/gu, " ")
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
    .trim();
  if (!title || placeholders.has(title.toLowerCase())) return;
  return Array.from(title).slice(0, maxTitleLength).join("").trimEnd();
}

export function projectTitleFromHTML(html: string): string | undefined {
  // Template contents live in an inert document. Only read text and metadata.
  const template = document.createElement("template");
  template.innerHTML = html;
  const title = Array.from(template.content.querySelectorAll("title")).find(
    (element) =>
      element.namespaceURI === "http://www.w3.org/1999/xhtml" &&
      !element.closest("noscript"),
  );
  const application = template.content.querySelector(
    'meta[name="application-name" i]:not(noscript *)',
  );
  return (
    normalizeTitle(title?.textContent) ??
    normalizeTitle(application?.getAttribute("content"))
  );
}
