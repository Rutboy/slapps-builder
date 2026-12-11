interface LibraryFile {
  name: string;
  bytes: number;
  sha256: string;
}

interface Library {
  id: string;
  name: string;
  version: string;
  purpose: string;
  promptTerms: string[];
  license: string;
  upstream: string;
  source?: { repository: string; commit: string };
  api: string;
  example: string;
  exampleMarkup: string;
  limitations: string;
  script: LibraryFile;
  notices: LibraryFile[];
}

export const libraries: Library[];
export function libraryPath(library: Library, file?: LibraryFile): string;
export function isManagedLibraryPath(path: string): boolean;
export function getLibraryFile(path: string): LibraryFile | undefined;
export function assertLibraryBytes(
  path: string,
  bytes: Uint8Array | ArrayBuffer,
): Promise<void>;
export function inspectProjectDependencies(files: Record<string, unknown>): {
  libraries: Library[];
  invalid: string[];
  references: { owner: string; path?: string; kind: string; value: string }[];
};
export function projectLibraryFiles(
  files: Record<string, unknown>,
): (LibraryFile & { path: string })[];
export function libraryPrompt(request: string, files?: Record<string, unknown>): string;
