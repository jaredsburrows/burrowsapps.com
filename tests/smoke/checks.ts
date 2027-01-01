// What the deployed site must answer. Pages come from its own sitemap, so a
// new page is checked without a change here.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { Answer, Client } from "./client.ts";

export type Result = { name: string; error: string | null; note: string };
type Page = { path: string; answer: Answer };

// The address the site names in its own documents, whatever address it is
// tested at (a local preview, for example).
const PUBLIC_ORIGIN = "https://burrowsapps.com";
const NAVIGATE = {
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Dest": "document",
};
const MISSING = "/smoke-test-no-such-page";
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
};
const DATA_POLICY = "default-src 'none'; frame-ancestors 'none'";
const PRIVATE_FILES = ["/README.md", "/wrangler.jsonc", "/_headers", "/.env", "/.gitignore", "/workers/contact/index.js"];
const EXPIRY_WARNING_DAYS = 14;

const typeOf = (answer: Answer): string => (answer.headers.get("Content-Type") ?? "").toLowerCase();
const policyOf = (answer: Answer): string => answer.headers.get("Content-Security-Policy") ?? "";

const scriptSources = (answer: Answer): string[] => {
  const found = policyOf(answer).split(";").map((part) => part.trim().split(/\s+/)).filter(([name]) => name === "script-src");
  assert.equal(found.length, 1, "the policy needs exactly one script-src");
  return found[0].slice(1);
};

export function nonceOf(answer: Answer): string {
  const nonces = scriptSources(answer).filter((source) => source.startsWith("'nonce-"));
  assert.equal(nonces.length, 1, `script-src has ${nonces.length} nonces, not one`);
  return nonces[0].slice("'nonce-".length, -1);
}

const attribute = (tag: string, name: string): string | undefined =>
  new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag)?.slice(1).find((value) => value !== undefined);

// Checks every script a browser would run against the policy, and returns how
// many inline ones only the nonce allows: those Cloudflare added.
export function checkScripts(answer: Answer): number {
  const sources = scriptSources(answer);
  const nonce = nonceOf(answer);
  assert.ok(!sources.includes("'unsafe-inline'"), "script-src has 'unsafe-inline'");
  let added = 0;
  for (const [, tag, body] of answer.text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script[^>]*>/gi)) {
    const type = attribute(tag, "type") ?? "";
    if (!["", "text/javascript", "module"].includes(type)) continue;
    const own = attribute(tag, "nonce");
    if (own !== undefined) assert.equal(own, nonce, "a script carries another nonce than the header");
    const src = attribute(tag, "src");
    if (src !== undefined) {
      const { origin } = new URL(src, answer.url);
      const source = origin === answer.url.origin ? "'self'" : origin;
      assert.ok(own === nonce || sources.includes(source), `the policy blocks ${src}`);
      continue;
    }
    const hash = `'sha256-${createHash("sha256").update(body).digest("base64")}'`;
    if (sources.includes(hash)) continue;
    assert.equal(own, nonce, `the policy blocks an inline script: ${body.trim().slice(0, 60)}`);
    added += 1;
  }
  return added;
}

// The path, query, and fragment of an address on the site, or null for any
// other address and for what Cloudflare itself adds to the page.
function onSite(raw: string, from: URL): URL | null {
  const url = new URL(raw.replaceAll("&amp;", "&"), from);
  if (url.origin !== PUBLIC_ORIGIN && url.origin !== from.origin) return null;
  if (url.pathname.startsWith("/cdn-cgi/")) return null;
  return new URL(`${url.pathname}${url.search}${url.hash}`, from);
}

const pathOf = (url: URL): string => `${url.pathname}${url.search}`;
const linksIn = (html: string): string[] => [...html.matchAll(/<(?:a|link|script|img)\b[^>]*?\s(?:href|src)="([^"]*)"/gi)].map(([, raw]) => raw);

// The spellings that redirect to a page.
const spellings = (path: string): string[] =>
  path === "/" ? ["/index.html", "/index"] : path.endsWith(".html") ? [path.slice(0, -".html".length), `${path.slice(0, -".html".length)}/`] : [];

export async function runChecks(client: Client, now: number = Date.now()): Promise<Result[]> {
  const results: Result[] = [];
  const check = async (name: string, run: () => Promise<string | void>): Promise<void> => {
    try {
      results.push({ name, error: null, note: (await run()) ?? "" });
    } catch (error) {
      results.push({ name, error: error instanceof Error ? error.message.split("\n")[0] : String(error), note: "" });
    }
  };
  const get = (path: string, headers: Record<string, string> = {}): Promise<Answer> => client.send(path, { headers });
  const json = async (path: string, status = 200): Promise<{ answer: Answer; body: Record<string, any> }> => {
    const answer = await get(path);
    assert.equal(answer.status, status, `${path} answered ${answer.status}`);
    assert.match(typeOf(answer), /^application\/(?:json|[\w.+-]+\+json)/, `${path} is ${typeOf(answer)}`);
    return { answer, body: JSON.parse(answer.text) };
  };
  const rpc = async (path: string, method: string, params: unknown, headers: Record<string, string>): Promise<Record<string, any>> => {
    const answer = await client.send(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    assert.equal(answer.status, 200, `${method} answered ${answer.status}`);
    assert.equal(policyOf(answer), DATA_POLICY, `${method} has another policy`);
    const body = JSON.parse(answer.text);
    assert.ok(body.result, `${method}: ${JSON.stringify(body.error)}`);
    return body.result;
  };

  const paths: string[] = [];
  await check("sitemap lists the pages", async () => {
    const answer = await get("/sitemap.xml");
    assert.equal(answer.status, 200, `answered ${answer.status}`);
    for (const [, loc] of answer.text.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const url = new URL(loc);
      assert.equal(url.origin, PUBLIC_ORIGIN, `${loc} is on another site`);
      paths.push(url.pathname);
    }
    assert.ok(paths.includes("/"), "the homepage is missing");
    return `${paths.length} pages`;
  });

  const pages: Page[] = [];
  for (const path of [...paths, MISSING]) {
    const missing = path === MISSING;
    const name = missing ? "missing page" : path;
    let answer: Answer | null = null;
    await check(`${name}: served with its headers`, async () => {
      const got = await get(path, NAVIGATE);
      assert.equal(got.status, missing ? 404 : 200, `answered ${got.status}`);
      assert.match(typeOf(got), missing ? /^text\/html/ : /^text\/html;\s*charset=utf-8/, `is ${typeOf(got)}`);
      assert.match(got.text, /<title>[^<]+<\/title>/i, "has no title");
      answer = got;
      pages.push({ path, answer: got });
      for (const [header, value] of Object.entries(SECURITY_HEADERS)) assert.equal(got.headers.get(header), value, `${header} is ${got.headers.get(header)}`);
      if (missing) return;
      const canonical = /<link rel="canonical" href="([^"]+)">/.exec(got.text)?.[1];
      assert.equal(canonical, `${PUBLIC_ORIGIN}${path}`, `canonical is ${canonical}`);
    });
    if (answer === null) continue;
    const first: Answer = answer;
    await check(`${name}: the policy allows every script`, async () => {
      const added = checkScripts(first);
      return `${added} added at the edge`;
    });
    await check(`${name}: a new nonce every time, never cached`, async () => {
      assert.notEqual(nonceOf(first), nonceOf(await get(path, NAVIGATE)), "two answers share a nonce");
      assert.match(first.headers.get("Cache-Control") ?? "", /\bno-(?:cache|store)\b/, "may be cached");
      assert.equal(first.headers.get("ETag"), null, "has an ETag");
    });
    await check(`${name}: the footer shows the current year`, async () => {
      const year = /<span id="year">(\d{4})<\/span>/.exec(first.text)?.[1];
      assert.equal(year, String(new Date(now).getUTCFullYear()), `shows ${year}`);
    });
    if (missing) continue;
    await check(`${name}: markdown for agents`, async () => {
      const alternate = /<([^>]+)>; rel="alternate"; type="text\/markdown"/.exec(first.headers.get("Link") ?? "")?.[1];
      assert.ok(alternate, "names no markdown version");
      const negotiated = await get(path, { Accept: "text/markdown" });
      assert.match(typeOf(negotiated), /^text\/markdown/, `Accept: text/markdown got ${typeOf(negotiated)}`);
      const file = await get(alternate);
      assert.equal(file.status, 200, `${alternate} answered ${file.status}`);
      // wrangler dev puts its own origin in place of the site's in headers.
      const canonicals = [PUBLIC_ORIGIN, client.base.origin].map((origin) => `<${origin}${path}>; rel="canonical"`);
      assert.ok(canonicals.includes(file.headers.get("Link") ?? ""), `${alternate} does not name the page as canonical`);
      assert.equal(file.text, negotiated.text, `${alternate} differs from the negotiated markdown`);
    });
  }

  const redirects: [string, string][] = [...paths.flatMap((path) => spellings(path).map((from): [string, string] => [from, path])), ["/security.txt", "/.well-known/security.txt"]];
  for (const [from, to] of redirects) {
    await check(`${from} is one 301 to ${to}`, async () => {
      const answer = await get(`${from}?smoke=1`, NAVIGATE);
      assert.equal(answer.status, 301, `answered ${answer.status}`);
      const target = onSite(answer.headers.get("Location") ?? "", answer.url);
      assert.ok(target && pathOf(target) === `${to}?smoke=1`, `goes to ${answer.headers.get("Location")}`);
      const end = await get(pathOf(target), NAVIGATE);
      assert.equal(end.status, 200, `${to} answered ${end.status}`);
    });
  }

  await check("every link on the pages works", async () => {
    const answers = new Map(pages.map(({ path, answer }) => [path, answer]));
    const broken: string[] = [];
    let count = 0;
    for (const { path, answer: page } of pages) {
      for (const raw of new Set(linksIn(page.text))) {
        const url = onSite(raw, page.url);
        if (url === null) continue;
        count += 1;
        const target = pathOf(url);
        try {
          const answer = target === path ? page : (answers.get(target) ?? (await get(target)));
          answers.set(target, answer);
          const id = decodeURIComponent(url.hash.slice(1));
          if (target !== MISSING && answer.status !== 200) broken.push(`${raw} on ${path} answered ${answer.status}`);
          else if (id && typeOf(answer).startsWith("text/html") && !answer.text.includes(`id="${id}"`)) broken.push(`${raw} on ${path} has no target`);
        } catch (error) {
          broken.push(`${raw} on ${path}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    assert.ok(count > 0, "no links found");
    assert.equal(broken.length, 0, broken.join("; "));
    return `${count} links`;
  });

  await check("robots.txt allows crawling and names the sitemap", async () => {
    const { status, text } = await get("/robots.txt");
    assert.equal(status, 200, `answered ${status}`);
    assert.ok(text.split("\n").includes(`Sitemap: ${PUBLIC_ORIGIN}/sitemap.xml`), "no Sitemap line");
    assert.doesNotMatch(text, /^Disallow:\s*\/\s*$/im, "disallows the whole site");
  });
  await check("security.txt has not expired", async () => {
    const { status, text } = await get("/.well-known/security.txt");
    assert.equal(status, 200, `answered ${status}`);
    const days = Math.floor((Date.parse(/^Expires: (.+)$/m.exec(text)?.[1] ?? "") - now) / 86_400_000);
    assert.ok(days >= EXPIRY_WARNING_DAYS, `expires in ${days} days: move Expires forward`);
    return `${days} days left`;
  });
  await check("repository files are not published", async () => {
    for (const path of PRIVATE_FILES) {
      const { status } = await get(path);
      // Cloudflare may refuse such a path itself.
      assert.ok(status === 404 || status === 403, `${path} answered ${status}`);
    }
  });

  await check("API: the index and every endpoint it lists", async () => {
    const { answer, body } = await json("/api/v1");
    assert.equal(policyOf(answer), DATA_POLICY, "has another policy");
    const endpoints = Object.values(body.endpoints as Record<string, string>);
    assert.ok(endpoints.length > 0, "lists no endpoint");
    for (const endpoint of endpoints) {
      const url = onSite(endpoint, client.base);
      assert.ok(url, `${endpoint} is on another site`);
      await json(pathOf(url));
    }
    return `${endpoints.length} endpoints`;
  });
  await check("API: status, company, and services", async () => {
    assert.equal((await json("/api/v1/status")).body.status, "ok");
    assert.equal((await json("/api/v1/company")).body.name, "Burrows Applications");
    assert.ok((await json("/api/v1/services")).body.services.length > 0, "no services");
  });
  await check("API: an unknown path is a JSON 404", async () => {
    await json("/api/v1/smoke-test-no-such-path", 404);
  });

  await check("MCP: discover, list tools, call a tool", async () => {
    const version = "2026-07-28";
    const meta = { "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientCapabilities": {} };
    const mcp = (method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
      rpc("/mcp", method, { ...params, _meta: meta }, { "MCP-Protocol-Version": version, "Mcp-Method": method, ...headers });
    await mcp("server/discover");
    const names = (await mcp("tools/list")).tools.map((tool: { name: string }) => tool.name);
    assert.ok(names.includes("get_company_profile"), `tools: ${names.join(" ")}`);
    const called = await mcp("tools/call", { name: "get_company_profile", arguments: {} }, { "Mcp-Name": "get_company_profile" });
    assert.match(JSON.stringify(called.content), /Burrows Applications/, "the tool names no company");
    return `${names.length} tools`;
  });
  await check("A2A: the card, and an answer to a message", async () => {
    await json("/.well-known/agent-card.json");
    const message = { messageId: "smoke-1", role: "ROLE_USER", parts: [{ text: "What does Burrows Applications build?" }] };
    const result = await rpc("/a2a", "SendMessage", { message }, { "A2A-Version": "1.0" });
    assert.ok(result.message?.parts?.length > 0, "the answer has no message");
  });
  return results;
}

export function format(results: readonly Result[]): string {
  const lines = results.map(({ name, error, note }) => (error === null ? `ok    ${name}${note && ` (${note})`}` : `FAIL  ${name}: ${error}`));
  const failed = results.filter(({ error }) => error !== null).length;
  return [...lines, "", `${results.length - failed} passed, ${failed} failed`].join("\n");
}
