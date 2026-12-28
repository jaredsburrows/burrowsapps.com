// The only way the smoke test talks to a site: one origin, no redirects
// followed, a timeout, one retry, and never the contact form's endpoint.

import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

export type Init = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal };
export type Transport = (url: URL, init: Init) => Promise<Response>;
export type Answer = { url: URL; status: number; headers: Headers; text: string };
export type Client = { base: URL; send(path: string, init?: Omit<Init, "signal">): Promise<Answer> };
export type ClientOptions = { transport?: Transport; timeoutMs?: number; retryDelayMs?: number };

// Cloudflare adds its scripts to HTML for browsers only.
export const BROWSER = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const READ_ONLY_POSTS = ["/mcp", "/a2a"];

// Throws for a request this test must never make. Anything under /api/contact
// is refused for every method, however it is spelled: a POST there sends mail.
export function guard(url: URL, base: URL, method: string): void {
  let path = url.pathname;
  try {
    // More than once, in case a percent sign is itself encoded.
    for (let previous = ""; previous !== path; ) [previous, path] = [path, decodeURIComponent(path)];
  } catch {
    throw new Error(`refused: ${url.pathname} is not a valid path`);
  }
  // Resolved again after decoding, so "/x/%2e%2e/api/contact" is seen too.
  // A decoded "?" or "#" is part of the path and must not end it here.
  const escaped = path.replace(/[\\/]+/g, "/").replace(/[?#]/g, encodeURIComponent);
  path = new URL(escaped, "http://localhost").pathname.toLowerCase();
  if (path.startsWith("/api/contact")) throw new Error(`refused: the smoke test never requests ${url.pathname}`);
  if (url.origin !== base.origin) throw new Error(`refused: ${url.origin} is not the site under test`);
  if (method === "POST" ? !READ_ONLY_POSTS.includes(url.pathname) : !["GET", "HEAD"].includes(method)) {
    throw new Error(`refused: ${method} ${url.pathname}`);
  }
}

// node:http and not fetch(): fetch() always overwrites Sec-Fetch-Mode, and
// "navigate" is what tells Cloudflare that a request is a browser's.
export const nodeTransport: Transport = (url, { method = "GET", headers, body, signal }) =>
  new Promise((resolve, reject) => {
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const outgoing = send(url, { method, headers, signal }, (incoming) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.on("error", reject);
      incoming.on("end", () => {
        const received = new Headers();
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) received.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
        const status = incoming.statusCode ?? 0;
        const content = [204, 205, 304].includes(status) ? null : Buffer.concat(chunks);
        resolve(new Response(content, { status, headers: received }));
      });
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });

export function makeClient(base: URL, { transport = nodeTransport, timeoutMs = 10_000, retryDelayMs = 1_000 }: ClientOptions = {}): Client {
  const attempt = async (url: URL, init: Init): Promise<Answer> => {
    const response = await transport(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    return { url, status: response.status, headers: response.headers, text: await response.text() };
  };
  return {
    base,
    async send(path, init = {}) {
      const url = new URL(path, base);
      const method = init.method ?? "GET";
      guard(url, base, method);
      const full: Init = { ...init, method, headers: { "User-Agent": BROWSER, Accept: "*/*", ...init.headers } };
      let answer = await attempt(url, full).catch(() => null);
      if (answer === null || answer.status >= 500) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        answer = await attempt(url, full);
      }
      if (answer.headers.get("cf-mitigated") === "challenge") {
        throw new Error(`${path}: Cloudflare answered with a bot challenge, so nothing about the site was checked`);
      }
      return answer;
    },
  };
}
