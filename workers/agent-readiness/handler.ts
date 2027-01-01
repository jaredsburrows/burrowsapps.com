// Serves the pages: Link headers, markdown for clients that ask, and redirects.

export type OriginFetch = (request: Request) => Promise<Response>;

export type PageLink = { href: string; rel: string; type?: string };
// asset: the path Cloudflare serves the HTML file at.
export type Page = { asset: string; markdown: string; links: readonly PageLink[] };

export const PAGES: Readonly<Record<string, Page>> = {
  "/": {
    asset: "/",
    markdown: "/index.md",
    links: [
      { href: "/index.md", rel: "alternate", type: "text/markdown" },
      { href: "/.well-known/api-catalog", rel: "api-catalog", type: "application/linkset+json" },
      { href: "/api/v1/openapi.json", rel: "service-desc", type: "application/vnd.oai.openapi+json" },
      { href: "/auth.md", rel: "service-doc", type: "text/markdown" },
      { href: "/.well-known/agent-skills/index.json", rel: "describedby", type: "application/json" },
      { href: "/.well-known/ai-catalog.json", rel: "describedby", type: "application/json" },
      { href: "/privacy.html", rel: "privacy-policy" },
      { href: "/terms.html", rel: "terms-of-service" },
    ],
  },
  "/privacy.html": {
    asset: "/privacy",
    markdown: "/privacy.md",
    links: [{ href: "/privacy.md", rel: "alternate", type: "text/markdown" }],
  },
  "/terms.html": {
    asset: "/terms",
    markdown: "/terms.md",
    links: [{ href: "/terms.md", rel: "alternate", type: "text/markdown" }],
  },
  "/services/android-app-development.html": {
    asset: "/services/android-app-development",
    markdown: "/services/android-app-development.md",
    links: [{ href: "/services/android-app-development.md", rel: "alternate", type: "text/markdown" }],
  },
  "/services/ios-app-development.html": {
    asset: "/services/ios-app-development",
    markdown: "/services/ios-app-development.md",
    links: [{ href: "/services/ios-app-development.md", rel: "alternate", type: "text/markdown" }],
  },
  "/services/kotlin-multiplatform.html": {
    asset: "/services/kotlin-multiplatform",
    markdown: "/services/kotlin-multiplatform.md",
    links: [{ href: "/services/kotlin-multiplatform.md", rel: "alternate", type: "text/markdown" }],
  },
  "/services/website-development.html": {
    asset: "/services/website-development",
    markdown: "/services/website-development.md",
    links: [{ href: "/services/website-development.md", rel: "alternate", type: "text/markdown" }],
  },
  "/services/ai-integration.html": {
    asset: "/services/ai-integration",
    markdown: "/services/ai-integration.md",
    links: [{ href: "/services/ai-integration.md", rel: "alternate", type: "text/markdown" }],
  },
};

// Other spellings of a page's address: "/privacy" and "/privacy/", "/index".
const otherPaths = ({ asset }: Page): string[] => (asset === "/" ? ["/index.html", "/index"] : [asset, `${asset}/`]);

const PAGE_REDIRECTS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(PAGES).flatMap(([path, page]) => otherPaths(page).map((other) => [other, path])),
);

// auth.md describes the same endpoints. /developers.html is a 404.
const REMOVED_FILES: Readonly<Record<string, string>> = {
  "/developers.md": "/auth.md",
};

// RFC 9116 lets older readers look here.
export const REDIRECTS: Readonly<Record<string, string>> = {
  ...PAGE_REDIRECTS,
  ...REMOVED_FILES,
  "/security.txt": "/.well-known/security.txt",
};

// Browsers can keep a 301 forever without a lifetime.
const REDIRECT_CACHE = "public, max-age=3600";

// The Location has no host, so a visitor to www stays on www.
export function redirectFor(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  if (!Object.hasOwn(REDIRECTS, url.pathname)) return null;
  return new Response(null, {
    status: 301,
    headers: {
      "Location": `${REDIRECTS[url.pathname]}${url.search}`,
      "Cache-Control": REDIRECT_CACHE,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function formatLinks(links: readonly PageLink[]): string {
  return links
    .map((link) => `<${link.href}>; rel="${link.rel}"${link.type ? `; type="${link.type}"` : ""}`)
    .join(", ");
}

// True only when text/markdown is named and ranks at least as high as HTML.
// A browser's "*/*" does not count.
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  let md = 0;
  let html = 0;
  for (const part of accept.split(",")) {
    const [rawType, ...params] = part.split(";");
    const type = rawType.trim().toLowerCase();
    let q = 1;
    for (const param of params) {
      const [key, value] = param.split("=");
      if (key.trim().toLowerCase() === "q" && value !== undefined) {
        const parsed = Number(value.trim());
        q = Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 1;
      }
    }
    if (type === "text/markdown") md = Math.max(md, q);
    if (type === "text/html" || type === "application/xhtml+xml") html = Math.max(html, q);
  }
  return md > 0 && md >= html;
}

// The estimate Cloudflare documents: bytes / 4.
export function estimateTokens(markdown: string): number {
  return Math.floor(new TextEncoder().encode(markdown).length / 4);
}

// Null when there is no usable markdown; the caller then serves HTML.
async function markdownResponse(request: Request, page: Page, originFetch: OriginFetch): Promise<Response | null> {
  const subrequest = new Request(new URL(page.markdown, request.url), {
    method: "GET",
    headers: { Accept: "text/markdown" },
    redirect: "manual",
  });
  const origin = await originFetch(subrequest);
  const contentType = origin.headers.get("Content-Type") ?? "";
  if (origin.status !== 200 || contentType.toLowerCase().startsWith("text/html")) return null;
  const markdown = await origin.text();
  if (markdown.trim() === "") return null;

  // Cloudflare's cache ignores Vary: Accept, so a cached copy could reach browsers.
  const headers = new Headers({
    "Content-Type": "text/markdown; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Vary": "Accept",
    "Link": formatLinks(page.links),
    "X-Markdown-Tokens": String(estimateTokens(markdown)),
  });
  const allowOrigin = origin.headers.get("Access-Control-Allow-Origin");
  if (allowOrigin !== null) headers.set("Access-Control-Allow-Origin", allowOrigin);
  return new Response(request.method === "HEAD" ? null : markdown, { status: 200, headers });
}

function varyCoversAccept(vary: string | null): boolean {
  return (vary ?? "").split(",").some((token) => ["accept", "*"].includes(token.trim().toLowerCase()));
}

// Cloudflare serves privacy.html at "/privacy" and redirects "/privacy.html"
// there, so read the page at the first address.
export function assetRequest(request: Request): Request {
  if (request.method !== "GET" && request.method !== "HEAD") return request;
  const url = new URL(request.url);
  const page = PAGES[url.pathname];
  if (!page || page.asset === url.pathname) return request;
  return new Request(new URL(page.asset, url), request);
}

export async function handle(request: Request, originFetch: OriginFetch): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return originFetch(request);
  const url = new URL(request.url);
  const page = PAGES[url.pathname];
  if (!page) return originFetch(request);

  if (prefersMarkdown(request.headers.get("Accept"))) {
    try {
      const markdown = await markdownResponse(request, page, originFetch);
      if (markdown) return markdown;
    } catch {
      // Serve the HTML page instead.
    }
  }

  // The router handles errors from this read.
  const response = await originFetch(assetRequest(request));
  try {
    if (response.status !== 200 && response.status !== 304) return response;
    const out = new Response(response.body, response);
    out.headers.append("Link", formatLinks(page.links));
    if (!varyCoversAccept(out.headers.get("Vary"))) out.headers.append("Vary", "Accept");
    return out;
  } catch {
    return response;
  }
}
