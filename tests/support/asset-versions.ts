// Pages load styles and scripts as /static/css/home.css?v=<hash of the file>,
// because browsers keep those files for a year.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const REPO = new URL("../../", import.meta.url);
const SITE_ORIGIN = "https://burrowsapps.com";

export const VERSION_LENGTH = 10;
export const VERSIONED_FOLDERS = ["/static/css/", "/static/js/"] as const;

// Matches the attribute, path, query, and fragment.
const REFERENCE = /\b(href|src)="(\/static\/(?:css|js)\/[^"?#]+)(?:\?([^"#]*))?(#[^"]*)?"/g;

export function versionOf(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, VERSION_LENGTH);
}

export function assetVersion(file: string): string {
  return versionOf(readFileSync(new URL(file, REPO)));
}

// "/static/js/home.js?v=3f9c2a71be"
export function versionedUrl(file: string): string {
  return `/${file}?v=${assetVersion(file)}`;
}

export type AssetReference = { attribute: "href" | "src"; path: string; query: string | null };

export function assetReferences(html: string): AssetReference[] {
  return [...html.matchAll(REFERENCE)].map(([, attribute, path, query]) => ({
    attribute: attribute as AssetReference["attribute"],
    path,
    query: query ?? null,
  }));
}

// Writes the current version into each URL.
export function stampAssetVersions(html: string): string {
  return html.replace(REFERENCE, (_match, attribute: string, path: string, _query, fragment: string | undefined) => {
    const file = path.slice(1);
    if (!existsSync(new URL(file, REPO))) throw new Error(`a page links ${path}, which does not exist`);
    return `${attribute}="${versionedUrl(file)}${fragment ?? ""}"`;
  });
}

type Attribute = { source: string; name: string; value: string };

// A script or link tag, and one attribute in any quoting style.
const LOADING_TAG = /<(script|link)(?=[\s/>])/gi;
const ATTRIBUTE = /[\s/]*(([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?)/y;

function attributesAt(html: string, from: number): Attribute[] {
  const attributes: Attribute[] = [];
  ATTRIBUTE.lastIndex = from;
  for (let match = ATTRIBUTE.exec(html); match !== null; match = ATTRIBUTE.exec(html)) {
    const [, source, name, double, single, unquoted] = match;
    attributes.push({ source, name: name.toLowerCase(), value: double ?? single ?? unquoted ?? "" });
  }
  return attributes;
}

// Lists the style and script URLs that the version script would not update.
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
