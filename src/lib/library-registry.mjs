import libraries from "./library-registry.json" with { type: "json" };

export { libraries };

const projectOrigin = "https://slapps-project.invalid";
const root = "/project/";
const registryFiles = new Map();
for (const library of libraries) {
  for (const file of [library.script, ...library.notices]) {
    registryFiles.set(libraryPath(library, file), { file, library });
  }
}

export function libraryPath(library, file = library.script) {
  return `vendor/${library.id}/${library.version}/${file.name}`;
}

export function isManagedLibraryPath(path) {
  return /^vendor(?:\/|$)/i.test(path);
}

export function getLibraryFile(path) {
  return registryFiles.get(path)?.file;
}

export async function assertLibraryBytes(path, bytes) {
  const file = getLibraryFile(path);
  if (!file || bytes.byteLength !== file.bytes)
    throw new Error(
      "Unrecognized managed library file or size mismatch: " + path,
    );
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (hex !== file.sha256)
    throw new Error("Managed library checksum mismatch: " + path);
}

function attribute(tag, name) {
  const pattern = new RegExp(
    `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  );
  const match = pattern.exec(tag);
  return match && (match[1] ?? match[2] ?? match[3]);
}

function projectReference(owner, value) {
  try {
    const base =
      projectOrigin + root + owner.split("/").map(encodeURIComponent).join("/");
    const url = new URL(value, base);
    if (url.origin !== projectOrigin || !url.pathname.startsWith(root)) return;
    return decodeURIComponent(url.pathname.slice(root.length));
  } catch {
    return;
  }
}

/** Snapshot/ZIP selection uses literal references. Dynamic URL construction
 * cannot grant access to vendor files omitted from the snapshot. */
export function inspectProjectDependencies(files) {
  const used = new Set();
  const invalid = new Set();
  const references = [];
  function collect(owner, value, kind) {
    if (!value || value.startsWith("#")) return;
    const path = projectReference(owner, value);
    const reserved = path && isManagedLibraryPath(path);
    if (reserved || /^\/?vendor(?:\/|$)/i.test(value)) {
      const managed = registryFiles.get(path);
      if (
        !managed ||
        path !== libraryPath(managed.library) ||
        !value.startsWith(".")
      ) {
        invalid.add(owner);
      } else {
        used.add(managed.library);
      }
    } else if (kind) {
      references.push({ owner, path, kind, value });
    }
  }
  for (const [owner, source] of Object.entries(files)) {
    if (typeof source !== "string" || isManagedLibraryPath(owner)) continue;
    if (/\.html?$/i.test(owner)) {
      const markup = source
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(
          /(<(script|style|textarea|title|xmp|iframe|noembed|noframes)\b(?:"[^"]*"|'[^']*'|[^'">])*>)[\s\S]*?(<\/\2\s*>)/gi,
          "$1$3",
        );
      for (const match of markup.matchAll(
        /<(script|link|img)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi,
      )) {
        const [, element, attrs] = match;
        const tag = element.toLowerCase();
        if (
          tag === "link" &&
          !/^(?:stylesheet|modulepreload)$/i.test(attribute(attrs, "rel") ?? "")
        )
          continue;
        const type = attribute(attrs, "type")?.toLowerCase();
        const kind =
          tag === "script" &&
          (!type || /^(?:(?:text|application)\/javascript)$/.test(type))
            ? "classic-script"
            : tag;
        collect(owner, attribute(attrs, tag === "link" ? "href" : "src"), kind);
      }
    } else if (/\.(?:css|m?js)$/i.test(owner)) {
      for (const match of source.matchAll(
        /["'`]((?:(?:\.\.?\/)*|\/)vendor\/[^"'\s`]+)["'`]/gi,
      )) {
        collect(owner, match[1]);
      }
    }
  }
  return { libraries: [...used], invalid: [...invalid], references };
}

export function projectLibraryFiles(files) {
  const { libraries, invalid } = inspectProjectDependencies(files);
  if (invalid.length)
    throw new Error(
      "Unknown or invalid managed library reference in " + invalid[0],
    );
  return libraries.flatMap((library) =>
    [library.script, ...library.notices].map((file) => ({
      ...file,
      path: libraryPath(library, file),
    })),
  );
}

export function libraryPrompt(request, files = {}) {
  const keywords = request.slice(0, 4000).toLowerCase();
  const usesSdk = inspectProjectDependencies(files).libraries.some(
    ({ id }) => id === "slapps-sdk",
  );
  return (
    "\n\nOptional managed libraries. Prefer native browser APIs when sufficient. When a requested library is listed, use it by loading its exact local classic script before app.js. Do not embed vendor code or build a replacement under the library name.\n" +
    libraries
      .map((lib) => {
        const row = `- ${lib.name} (${lib.purpose}): ./${libraryPath(lib)}. ${lib.api} ${lib.limitations}`;
        const relevant = lib.promptTerms.some((term) =>
          keywords.includes(term),
        );
        if (lib.id === "slapps-sdk" && !relevant && !usesSdk) {
          return "- Managed persistence is available from slapps sdk for apps that need to keep user data across runs. Request it explicitly in the project when needed.";
        }
        return relevant || (lib.id === "slapps-sdk" && usesSdk)
          ? row + " Example with " + lib.exampleMarkup + " — " + lib.example
          : row;
      })
      .join("\n")
  );
}
