// Adds a new CSP nonce to every HTML response. Cloudflare adds an inline script
// that changes on every request, so a hash cannot allow it. It reads the nonce
// from the header and puts it on the script.
//
// A page must never be paired with another response's nonce, so pages are sent in
// full (no 304), without validators, and are not stored in shared caches.

const CONDITIONS = ["If-None-Match", "If-Modified-Since", "If-Match", "If-Unmodified-Since", "If-Range", "Range"];
const CACHE = "private, no-cache";
const NONCE_BYTES = 18;

// Drops conditions and ranges, so the page is always sent in full.
export function unconditional(request: Request): Request {
  if (request.method !== "GET" && request.method !== "HEAD") return request;
  if (!CONDITIONS.some((name) => request.headers.has(name))) return request;
  const headers = new Headers(request.headers);
  for (const name of CONDITIONS) headers.delete(name);
  return new Request(request, { headers });
}

// A multiple of three bytes needs no "=" padding.
export function makeNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(NONCE_BYTES))));
}

// Null unless there is one policy with one plain script-src. Adding a nonce to
// 'none' would turn it into permission.
export function policyWithNonce(policy: string, nonce: string): string | null {
  if (policy.includes(",")) return null;
  const directives = policy.split(";");
  const names = directives.map((directive) => directive.trim().split(/\s+/)[0].toLowerCase());
  const index = names.indexOf("script-src");
  if (index < 0 || names.lastIndexOf("script-src") !== index) return null;
  if (/\s'(?:none'|nonce-)/i.test(directives[index])) return null;
  directives[index] = `${directives[index].trimEnd()} 'nonce-${nonce}'`;
  return directives.join(";");
}

export function withNonce(response: Response): Response {
  if (response.status === 304) return response;
  if (!/^text\/html\s*(?:;|$)/i.test(response.headers.get("Content-Type") ?? "")) return response;
  const policy = policyWithNonce(response.headers.get("Content-Security-Policy") ?? "", makeNonce());
  if (policy === null) return response;
  const out = new Response(response.body, response);
  out.headers.set("Content-Security-Policy", policy);
  out.headers.set("Cache-Control", CACHE);
  out.headers.delete("ETag");
  out.headers.delete("Last-Modified");
  return out;
}
