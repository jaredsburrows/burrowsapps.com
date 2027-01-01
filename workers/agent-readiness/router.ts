// Routes every request that reaches the Worker. API paths are answered here and
// never fall through to files. Everything else falls back to the plain file if
// the Worker fails.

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

// Files under an owned prefix.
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

// Logs requests for markdown and from Browser Rendering. Never log an IP address,
// user agent, cookie, referrer, or query value.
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

  const redirect = redirectFor(request);
  if (redirect) return redirect;

  deps.passThrough();
  let response: Response;
  try {
    const page = await handle(unconditional(request), deps.originFetch);
    response = withNonce(await withYear(request, page, deps.now()));
  } catch (error) {
    // Serve the plain file, with the policy from _headers.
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
