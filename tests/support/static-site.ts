// Emulates the deployed site from .assetsignore, _headers, and wrangler.jsonc,
// so tests check what visitors get. It follows the Cloudflare static assets docs
// and what wrangler dev does.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { route } from "../../workers/agent-readiness/router.ts";
import { makeBaseEnv, makeDeps } from "../../workers/agent-readiness/testing.ts";
import type { TestEnv } from "../../workers/agent-readiness/testing.ts";
import { PUBLISHED_FILES } from "./published-files.ts";

const REPO = new URL("../../", import.meta.url);

// Case-sensitive, like Cloudflare.
export function isPublished(relative: string): boolean {
  return PUBLISHED_FILES.includes(relative);
}

export function publishedPaths(): string[] {
  return [...PUBLISHED_FILES].sort();
}

// Reads directory listings, because macOS ignores case in file names.
export function existsExactly(relative: string): boolean {
  let folder = REPO;
  const parts = relative.split("/");
  for (const [index, part] of parts.entries()) {
    if (!existsSync(folder) || !readdirSync(folder).includes(part)) return false;
    folder = new URL(`./${part}${index < parts.length - 1 ? "/" : ""}`, folder);
  }
  return statSync(folder).isFile();
}

// "a.html" is served at "/a", and "a/index.html" at "/a/".
export function servedPath(relative: string): string {
  if (relative === "index.html" || relative.endsWith("/index.html")) return `/${relative.slice(0, -"index.html".length)}`;
  if (relative.endsWith(".html")) return `/${relative.slice(0, -".html".length)}`;
  return `/${relative}`;
}

type Resolved = { file: string } | { redirect: string } | null;

// The redirects of html_handling "auto-trailing-slash". A folder with no
// index.html is a 404.
function resolve(pathname: string): Resolved {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (!path.startsWith("/")) return null;
  if (path.includes("//")) {
    const collapsed = path.replace(/\/{2,}/g, "/");
    return resolve(collapsed) === null ? null : { redirect: collapsed };
  }
  const relative = path.slice(1);
  if (relative.split("/").some((segment) => segment === "." || segment === "..")) return null;
  if (path.endsWith(".html")) return isPublished(relative) ? { redirect: servedPath(relative) } : null;
  if (path.endsWith("/")) {
    if (isPublished(`${relative}index.html`)) return { file: `${relative}index.html` };
    if (path !== "/" && isPublished(`${relative.slice(0, -1)}.html`)) return { redirect: path.slice(0, -1) };
    return null;
  }
  if (isPublished(relative)) return { file: relative };
  if (path.endsWith("/index") && isPublished(`${relative}.html`)) return { redirect: servedPath(`${relative}.html`) };
  if (isPublished(`${relative}.html`)) return { file: `${relative}.html` };
  return null;
}

// Null for a redirect or a missing file.
export function publishedFile(pathname: string): URL | null {
  const resolved = resolve(pathname);
  return resolved !== null && "file" in resolved ? new URL(`./${resolved.file}`, REPO) : null;
}

type SiteConfig = { assets: { run_worker_first: string[] } };

// Drops comment lines, which leaves plain JSON.
const siteConfig = (): SiteConfig =>
  JSON.parse(
    readFileSync(new URL("wrangler.jsonc", REPO), "utf8")
      .split("\n")
      .filter((line) => !/^\s*\/\//.test(line))
      .join("\n"),
  );

export function workerFirstPatterns(): string[] {
  return siteConfig().assets.run_worker_first;
}

// "*" matches anything, including "/" and nothing. The query string is ignored.
export function globMatches(pattern: string, pathname: string): boolean {
  const source = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${source}$`).test(pathname);
}

export function runsWorkerFirst(pathname: string): boolean {
  const patterns = workerFirstPatterns();
  if (patterns.some((pattern) => pattern.startsWith("!") && globMatches(pattern.slice(1), pathname))) return false;
  return patterns.some((pattern) => !pattern.startsWith("!") && globMatches(pattern, pathname));
}

export type HeaderRule = { pattern: string; headers: [string, string][] };

// A line starting with "/" opens a rule; the indented lines are its headers.
export function headerRules(): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of readFileSync(new URL("_headers", REPO), "utf8").split("\n")) {
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      rules.push({ pattern: line.trim(), headers: [] });
      continue;
    }
    const current = rules.at(-1);
    const colon = line.indexOf(":");
    if (!current || colon < 0) throw new Error(`_headers: unexpected line ${JSON.stringify(line)}`);
    current.headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return rules;
}

export const ruleMatches = (pattern: string, pathname: string): boolean =>
  pattern.endsWith("*") ? pathname.startsWith(pattern.slice(0, -1)) : pathname === pattern;

// A header set by two matching rules is joined with ", ".
export function headersFor(pathname: string): Headers {
  const headers = new Headers();
  for (const rule of headerRules()) {
    if (!ruleMatches(rule.pattern, pathname)) continue;
    for (const [name, value] of rule.headers) headers.append(name, value);
  }
  return headers;
}

// The types Cloudflare infers in production, which has no charset (wrangler dev
// adds one).
const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html",
  ".md": "text/markdown",
  ".json": "application/json",
  ".txt": "text/plain",
  ".xml": "application/xml",
  ".css": "text/css",
  ".js": "text/javascript",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/vnd.microsoft.icon",
};

// Cloudflare's default.
const DEFAULT_CACHE = "public, max-age=0, must-revalidate";

const extension = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
};

const isRead = (request: Request): boolean => request.method === "GET" || request.method === "HEAD";

// What env.ASSETS.fetch() answers.
export async function assetFetch(request: Request): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const resolved = resolve(pathname);
  if (resolved !== null && !isRead(request)) return new Response(null, { status: 405 });
  if (resolved !== null && "redirect" in resolved) {
    return new Response(null, { status: 307, headers: { Location: `${resolved.redirect}${search}` } });
  }
  const headers = headersFor(pathname);
  if (resolved === null) {
    headers.set("Content-Type", TYPES[".html"]);
    const body = request.method === "HEAD" ? null : readFileSync(new URL("404.html", REPO));
    return new Response(body, { status: 404, headers });
  }
  const type = TYPES[extension(resolved.file)];
  if (!headers.has("Content-Type") && type) headers.set("Content-Type", type);
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", DEFAULT_CACHE);
  const body = readFileSync(new URL(`./${resolved.file}`, REPO));
  const etag = `"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`;
  headers.set("ETag", etag);
  if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : body, { status: 200, headers });
}

const COMPRESSIBLE = /^(?:text\/|application\/(?:json|xml|javascript|[\w.+-]+\+json))/;

// wrangler dev gzips text and leaves Vary as it was.
async function encode(request: Request, response: Response): Promise<Response> {
  const accepts = (request.headers.get("Accept-Encoding") ?? "").toLowerCase().includes("gzip");
  const type = response.headers.get("Content-Type") ?? "";
  if (!accepts || response.status !== 200 || response.body === null || response.headers.has("Content-Encoding") || !COMPRESSIBLE.test(type)) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("Content-Encoding", "gzip");
  headers.delete("Content-Length");
  return new Response(gzipSync(Buffer.from(await response.arrayBuffer())), { status: response.status, headers });
}

// The Worker for paths in run_worker_first, and static files for the rest.
export async function site(request: Request, env: TestEnv = makeBaseEnv(), now?: number): Promise<Response> {
  const { pathname } = new URL(request.url);
  const deps = makeDeps();
  if (now !== undefined) deps.clock.ms = now;
  deps.setOrigin(assetFetch);
  const response = runsWorkerFirst(pathname) ? await route(request, env, deps) : await assetFetch(request);
  return encode(request, response);
}
