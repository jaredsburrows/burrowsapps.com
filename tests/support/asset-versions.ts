// How the pages name their styles and scripts: /static/css/home.css?v=<version>.
// _headers caches these folders for a year as immutable, so a URL must never
// serve different bytes twice. The version is taken from the file's bytes, so
// it changes exactly when the file does.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const REPO = new URL("../../", import.meta.url);

export const VERSION_LENGTH = 10;
export const VERSIONED_FOLDERS = ["/static/css/", "/static/js/"] as const;

// An href or src into one of VERSIONED_FOLDERS: the attribute, the path, the
// query without its "?", and the fragment with its "#".
const REFERENCE = /\b(href|src)="(\/static\/(?:css|js)\/[^"?#]+)(?:\?([^"#]*))?(#[^"]*)?"/g;

// The first VERSION_LENGTH hexadecimal characters of the SHA-256 of the bytes.
export function versionOf(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, VERSION_LENGTH);
}

// The version of a file in the repository, by its path from the root: "static/js/home.js".
export function assetVersion(file: string): string {
  return versionOf(readFileSync(new URL(file, REPO)));
}

// "/static/js/home.js?v=3f9c2a71be"
export function versionedUrl(file: string): string {
  return `/${file}?v=${assetVersion(file)}`;
}

export type AssetReference = { attribute: "href" | "src"; path: string; query: string | null };

// Every href="…" or src="…" in the page whose value starts with a versioned folder.
export function assetReferences(html: string): AssetReference[] {
  return [...html.matchAll(REFERENCE)].map(([, attribute, path, query]) => ({
    attribute: attribute as AssetReference["attribute"],
    path,
    query: query ?? null,
  }));
}

// The page with each of those URLs given ?v=<version of the file it names>.
// Pure. The value already there is ignored, so the result depends only on the
// asset files, and stamping twice gives the same text as stamping once.
export function stampAssetVersions(html: string): string {
  return html.replace(REFERENCE, (_match, attribute: string, path: string, _query, fragment: string | undefined) => {
    const file = path.slice(1);
    if (!existsSync(new URL(file, REPO))) throw new Error(`a page links ${path}, which does not exist`);
    return `${attribute}="${versionedUrl(file)}${fragment ?? ""}"`;
  });
}
