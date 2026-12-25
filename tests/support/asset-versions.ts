// How the pages name their styles and scripts: /static/css/home.css?v=<version>.
// _headers caches these folders for a year as immutable, so a URL must never
// serve different bytes twice. The version is taken from the file's bytes, so
// it changes exactly when the file does.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const REPO = new URL("../../", import.meta.url);
const SITE_ORIGIN = "https://burrowsapps.com";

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

type Attribute = { source: string; name: string; value: string };

// The opening tags of the elements that load styles and scripts, up to their
// first attribute, and one attribute: double-quoted, single-quoted, unquoted,
// or without a value.
const LOADING_TAG = /<(script|link)(?=[\s/>])/gi;
const ATTRIBUTE = /[\s/]*(([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?)/y;

// The attributes of the opening tag whose name ends at `from`, as written.
function attributesAt(html: string, from: number): Attribute[] {
  const attributes: Attribute[] = [];
  ATTRIBUTE.lastIndex = from;
  for (let match = ATTRIBUTE.exec(html); match !== null; match = ATTRIBUTE.exec(html)) {
    const [, source, name, double, single, unquoted] = match;
    attributes.push({ source, name: name.toLowerCase(), value: double ?? single ?? unquoted ?? "" });
  }
  return attributes;
}

// What is wrong with the style and script URLs of a page, one line for each. It
// reads every <script src> and <link href> as a browser does, whatever the
// quoting, and wants each one on this site to be written exactly as
// stampAssetVersions writes it: any other form would never get a new version.
// A <link> counts when it is a stylesheet or, like a preload, names a file in
// VERSIONED_FOLDERS. URLs on other hosts are not checked.
export function assetReferenceProblems(page: string, html: string): string[] {
  const problems: string[] = [];
  for (const tag of html.matchAll(LOADING_TAG)) {
    const attributes = attributesAt(html, tag.index + tag[0].length);
    const isScript = tag[1].toLowerCase() === "script";
    const attribute = isScript ? "src" : "href";
    const reference = attributes.find(({ name }) => name === attribute);
    const url = reference && URL.parse(reference.value, `${SITE_ORIGIN}/${page}`);
    if (!url || url.origin !== SITE_ORIGIN) continue;

    const versioned = VERSIONED_FOLDERS.some((folder) => url.pathname.startsWith(folder));
    const rel = attributes.find(({ name }) => name === "rel")?.value ?? "";
    const loadsCode = isScript || rel.toLowerCase().split(/\s+/).includes("stylesheet");
    if (!versioned && !loadsCode) continue;

    const file = url.pathname.slice(1);
    if (!versioned) {
      problems.push(`${page} loads ${reference.source}, which is in none of ${VERSIONED_FOLDERS.join(", ")}`);
    } else if (!existsSync(new URL(file, REPO))) {
      problems.push(`${page} loads ${reference.source}, which does not exist`);
    } else {
      const expected = `${attribute}="${versionedUrl(file)}${url.hash}"`;
      if (reference.source !== expected) problems.push(`${page} loads ${reference.source}, which must be ${expected}`);
    }
  }
  return problems;
}
