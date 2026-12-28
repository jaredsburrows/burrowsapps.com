// A fresh Content-Security-Policy nonce on every HTML response the Worker
// returns. Cloudflare adds an inline script (JavaScript Detections) to HTML at
// the edge, with bytes that change on every request, so no hash can allow it.
// Cloudflare reads the policy in the response header and puts the nonce it
// finds there on the scripts it adds, so only the header needs one: the pages'
// own inline script stays allowed by its hash in _headers.
//
// The nonce ends up in the body too, so a body must only ever be used with the
// header it was sent with:
//   - The request for the file carries no condition or range, so the answer is
//     never a 304, whose new policy would be applied to a stored old body.
//   - The response has no ETag or Last-Modified: the file's validator says
//     nothing about a body the edge has added a nonce to.
//   - It is "private, no-cache": no shared cache keeps it, so visitors never
//     share a nonce, and a browser asks again before it uses its own copy.
//     "no-store" would add nothing, since a stored copy keeps its body and its
//     header together, and it could cost visitors the instant Back button.

const CONDITIONS = ["If-None-Match", "If-Modified-Since", "If-Match", "If-Unmodified-Since", "If-Range", "Range"];
const CACHE = "private, no-cache";
const NONCE_BYTES = 18;

// The request to read a file with, always answered in full. A request with
// nothing to remove is returned as it is.
export function unconditional(request: Request): Request {
  if (request.method !== "GET" && request.method !== "HEAD") return request;
  if (!CONDITIONS.some((name) => request.headers.has(name))) return request;
  const headers = new Headers(request.headers);
  for (const name of CONDITIONS) headers.delete(name);
  return new Request(request, { headers });
}

// 144 random bits. A multiple of three bytes needs no "=" at the end.
export function makeNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(NONCE_BYTES))));
}

// The policy with the nonce at the end of script-src, or null when it is not
// one policy with one plain script-src: two policies in one header (a comma),
// no script-src or two of them, a nonce already there, or 'none', which a
// nonce would turn into permission.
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

// Any other response, a 304, and HTML whose policy cannot take a nonce are
// returned as they are.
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
