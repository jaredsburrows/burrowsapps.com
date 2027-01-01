// Decides, for each request, whether the Worker answers it itself (an "owned"
// path), decorates one of the pages, answers a path in
// REDIRECTS with a redirect, or hands the request to the asset router.
//
// assets.run_worker_first in wrangler.jsonc sends every request here except the
// ones for files that are not pages; the asset router answers those without
// running this code. A path with no file comes here too, so the 404 page gets
// its nonce like every other page.
//
// Owned paths never fall through to the static files: an internal failure is
// a 500 from here, and passThroughOnException is not armed for them. For
// everything else, failing open means serving the plain file.

import { endpoint as a2a } from "./a2a.ts";
import { handle as api } from "./api.ts";
import { assetRequest, handle, redirectFor } from "./handler.ts";
import { CARD_PATH, endpoint as mcp } from "./mcp.ts";
import { unconditional, withNonce } from "./nonce.ts";
import { json } from "./http.ts";
import { withYear } from "./year.ts";
import type { Deps, Env } from "./http.ts";

const SITE_HOST = "burrowsapps.com";

type Handler = (request: Request, env: Env, deps: Deps, url: URL) => Promise<Response>;

const notFound = async (): Promise<Response> => json(404, { error: "not_found" });

const publicApi: Handler = (request, env, deps, url) => api(request, env, deps, url);

const ROUTES: Readonly<Record<string, Handler>> = {
  "/api/v1": publicApi,
  "/api/v1/": publicApi,
  "/api/v1/company": publicApi,
  "/api/v1/services": publicApi,
  "/api/v1/status": publicApi,
  "/api/v1/openapi.json": publicApi,
  "/mcp": (request, env) => mcp(request, env),
  "/a2a": (request, env) => a2a(request, env),
};

export const OWNED_EXACT: readonly string[] = Object.keys(ROUTES);
export const OWNED_PREFIXES: readonly string[] = ["/api/v1/", "/mcp/"];

// Static files that live under an owned prefix. The asset router serves
// them; if a request for one reaches the Worker it is handed back.
export const STATIC_UNDER_OWNED: readonly string[] = [CARD_PATH];

export function isOwned(pathname: string): boolean {
  if (STATIC_UNDER_OWNED.includes(pathname)) return false;
  return OWNED_EXACT.includes(pathname) || OWNED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function served(response: Response): "markdown" | "html" | "other" {
  const type = (response.headers.get("Content-Type") ?? "").toLowerCase();
  if (type.startsWith("text/markdown")) return "markdown";
  if (type.startsWith("text/html")) return "html";
  return "other";
}

// One line for any request that asks for markdown or comes from Browser
// Rendering, so the scanner's probe can be seen in Workers Logs. It records
// request shape only: no IP, user agent, cookie, referrer, or query value.
export function logProbe(request: Request, url: URL, response: Response, deps: Deps): void {
  const accept = request.headers.get("Accept") ?? "";
  const brapi = request.headers.has("cf-brapi-devtools");
  if (!accept.toLowerCase().includes("markdown") && !brapi) return;
  const entry = {
    event: "probe",
    method: request.method,
    path: url.pathname.slice(0, 120),
    queryKeys: [...url.searchParams.keys()].slice(0, 5).map((key) => key.slice(0, 32)),
    accept: accept.slice(0, 120),
    brapi,
    cfWorker: (request.headers.get("cf-worker") ?? "").slice(0, 64),
    fetchMode: (request.headers.get("Sec-Fetch-Mode") ?? "").slice(0, 16),
    fetchDest: (request.headers.get("Sec-Fetch-Dest") ?? "").slice(0, 16),
    served: served(response),
    status: response.status,
  };
  deps.log(JSON.stringify(entry));
}

async function owned(request: Request, env: Env, deps: Deps, url: URL): Promise<Response> {
  const handler = ROUTES[url.pathname] ?? notFound;
  try {
    return await handler(request, env, deps, url);
  } catch (error) {
    console.error("agent-readiness owned path failed:", String(error));
    return json(500, { error: "internal_error" });
  }
}

export async function route(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  if (url.hostname === SITE_HOST && isOwned(url.pathname)) return owned(request, env, deps, url);

  // "/index.html", "/privacy", "/privacy/", and the like: one hop to the page's
  // public URL. The Worker's own read of a page goes through the binding and
  // never comes back here.
  const redirect = redirectFor(request);
  if (redirect) return redirect;

  // Last line of defense for pages the Worker only decorates or passes through.
  deps.passThrough();
  let response: Response;
  try {
    const page = await handle(unconditional(request), deps.originFetch);
    response = withNonce(await withYear(request, page, deps.now()));
  } catch (error) {
    // Fail open: serve the plain file, undecorated and with the policy from
    // _headers, which allows all but the script added at the edge. Read it from
    // the path the asset router serves it at ("/privacy", not the redirect at
    // "/privacy.html").
    console.error("agent-readiness failed open:", String(error));
    response = await deps.originFetch(assetRequest(request));
  }
  try {
    logProbe(request, url, response, deps);
  } catch (error) {
    console.error("agent-readiness probe log failed:", String(error));
  }
  return response;
}
