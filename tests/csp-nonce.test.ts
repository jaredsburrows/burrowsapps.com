// The per-request nonce in script-src, which lets the inline script Cloudflare
// adds at the edge run without 'unsafe-inline'.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PAGES } from "../workers/agent-readiness/handler.ts";
import { makeNonce, policyWithNonce, unconditional, withNonce } from "../workers/agent-readiness/nonce.ts";
import { route } from "../workers/agent-readiness/router.ts";
import { BROWSER_ACCEPT, makeBaseEnv, makeDeps } from "../workers/agent-readiness/testing.ts";
import { policy as staticPolicy } from "./support/csp.ts";
import { HTML_PAGES } from "./support/pages.ts";
import { assetFetch, headersFor, runsWorkerFirst, site } from "./support/static-site.ts";

const REPO = new URL("../", import.meta.url);
const SITE = "https://burrowsapps.com";
const NONCE = /^'nonce-([A-Za-z0-9+/]{22,}={0,2})'$/;
const STATIC = headersFor("/").get("Content-Security-Policy") ?? "";
const pathOf = (file: string): string => (file === "index.html" ? "/" : `/${file}`);
const HTML: [string, string, number][] = [
  ...HTML_PAGES.filter((file) => file !== "404.html").map((file): [string, string, number] => [pathOf(file), file, 200]),
  ["/404", "404.html", 200],
  ["/no-such-page", "404.html", 404],
  ["/services/no-such-service.html", "404.html", 404],
];

const ask = (path: string, init: RequestInit = {}): Request =>
  new Request(`${SITE}${path}`, { ...init, headers: { Accept: BROWSER_ACCEPT, "Sec-Fetch-Mode": "navigate", ...init.headers } });

const directives = (header: string): Map<string, string[]> =>
  new Map(header.split(";").map((part) => part.trim().split(/\s+/)).map(([name, ...sources]) => [name, sources]));

const nonceOf = (response: Response): string => {
  const sources = directives(response.headers.get("Content-Security-Policy") ?? "").get("script-src") ?? [];
  const nonces = sources.map((source) => NONCE.exec(source)?.[1]).filter((nonce) => nonce !== undefined);
  assert.equal(nonces.length, 1, `one nonce expected: ${sources.join(" ")}`);
  return nonces[0];
};

test("CN1: every page is in PAGES and runs the Worker first, so none is served without a nonce", async () => {
  for (const path of HTML_PAGES.filter((file) => file !== "404.html").map(pathOf)) {
    assert.ok(Object.hasOwn(PAGES, path), `${path} is not in PAGES`);
    assert.ok(runsWorkerFirst(path), `${path} is not in run_worker_first`);
  }
});

for (const [path, file, status] of HTML) {
  test(`CN2: ${path} adds one nonce to script-src and changes nothing else in the policy or the page`, async () => {
    const response = await site(ask(path));
    assert.equal(response.status, status);
    const nonce = nonceOf(response);
    assert.ok(Buffer.from(nonce, "base64").length >= 16, "fewer than 128 bits");
    assert.equal((response.headers.get("Content-Security-Policy") ?? "").replace(` 'nonce-${nonce}'`, ""), STATIC);
    assert.equal(await response.text(), await readFile(new URL(file, REPO), "utf8"));
  });

  test(`CN3: ${path} never repeats a nonce, for GET or HEAD`, async () => {
    const seen = new Set<string>();
    for (const method of ["GET", "GET", "HEAD", "HEAD"]) {
      const response = await site(ask(path, { method }));
      assert.equal(response.status, status);
      if (method === "HEAD") assert.equal(await response.text(), "");
      seen.add(nonceOf(response));
    }
    assert.equal(seen.size, 4);
  });

  test(`CN4: ${path} is kept out of shared caches and carries no validator`, async () => {
    const { headers } = await site(ask(path));
    assert.equal(headers.get("Cache-Control"), "private, no-cache");
    assert.equal(headers.get("ETag"), null);
    assert.equal(headers.get("Last-Modified"), null);
  });
}

test("CN5: a browser that stored a page before the nonce existed gets it in full, not a 304", async () => {
  for (const [path, page] of Object.entries(PAGES)) {
    const etag = (await assetFetch(ask(page.asset))).headers.get("ETag");
    assert.ok(etag, "the asset router sends an ETag");
    const headers = { "If-None-Match": etag, "If-Modified-Since": new Date().toUTCString(), Range: "bytes=0-9" };
    assert.equal((await assetFetch(ask(page.asset, { headers }))).status, 304, "the file itself revalidates");
    for (const method of ["GET", "HEAD"]) {
      const response = await site(ask(path, { method, headers }));
      assert.equal(response.status, 200, `${method} ${path}`);
      nonceOf(response);
    }
  }
});

test("CN6: markdown, redirects, JSON, and files get no nonce", async () => {
  const others: [string, RequestInit][] = [
    ["/", { headers: { Accept: "text/markdown" } }],
    ["/index.md", {}],
    ["/privacy", {}],
    ["/security.txt", {}],
    ["/api/v1", {}],
    ["/robots.txt", {}],
    ["/static/js/home.js", {}],
  ];
  for (const [path, init] of others) {
    const { headers } = await site(ask(path, init));
    assert.ok(!(headers.get("Content-Security-Policy") ?? "").includes("nonce-"), path);
    assert.notEqual(headers.get("Cache-Control"), "private, no-cache", path);
  }
  assert.equal((await site(ask("/", { headers: { Accept: "text/markdown" } }))).headers.get("Cache-Control"), "private, no-store");
});

test("CN7: failing open serves the page with the policy from _headers", async (t) => {
  t.mock.method(console, "error", () => {});
  const failures: [string, () => void][] = [
    ["the first read throws", () => {}],
    ["no random numbers", () => void t.mock.method(crypto, "getRandomValues", () => { throw new Error("no entropy"); })],
  ];
  for (const [index, [label, arrange]] of failures.entries()) {
    arrange();
    const deps = makeDeps();
    deps.setOrigin((request) => {
      if (index === 0 && deps.originCalls.length === 1) throw new Error("assets unavailable");
      return assetFetch(request);
    });
    const response = await route(ask("/privacy.html"), makeBaseEnv(), deps);
    assert.equal(response.status, 200, label);
    assert.equal(response.headers.get("Content-Security-Policy"), STATIC, label);
    assert.match(await response.text(), /<title>/, label);
  }
});

test("CN8: the nonce joins the hash and the hosts at the end of script-src", async () => {
  const sources = directives(policyWithNonce(STATIC, "abc") ?? "").get("script-src");
  assert.deepEqual(sources, [...(staticPolicy().get("script-src") ?? []), "'nonce-abc'"]);
  assert.equal(policyWithNonce("Script-Src 'self' ; img-src *", "abc"), "Script-Src 'self' 'nonce-abc'; img-src *");
  assert.equal(policyWithNonce("script-src", "abc"), "script-src 'nonce-abc'");
});

test("CN9: a missing or odd policy is left as it is", async () => {
  const odd = [
    null,
    "",
    "default-src 'self'",
    "script-src-elem 'self'",
    "script-src 'none'",
    "script-src 'self' 'nonce-old'",
    "script-src 'self'; script-src *",
    "script-src 'self', script-src *",
  ];
  for (const value of odd) {
    if (value !== null) assert.equal(policyWithNonce(value, "abc"), null, value);
    const headers = new Headers({ "Content-Type": "text/html", ETag: '"a"' });
    if (value !== null) headers.set("Content-Security-Policy", value);
    const response = new Response("<p>", { headers });
    assert.equal(withNonce(response), response, String(value));
  }
});

test("CN10: only HTML with a body to pair is changed, whatever the case or charset of its type", async () => {
  const make = (type: string, status = 200): Response =>
    new Response(status === 304 ? null : "x", { status, headers: { "Content-Type": type, "Content-Security-Policy": STATIC } });
  for (const type of ["text/html", "TEXT/HTML; charset=utf-8", "text/html ;charset=utf-8"]) nonceOf(withNonce(make(type)));
  nonceOf(withNonce(make("text/html", 500)));
  for (const response of [make("text/htmlx"), make("text/markdown"), make("application/json"), make("text/html", 304)]) {
    assert.equal(withNonce(response), response);
  }
});

test("CN11: unconditional removes only conditions and ranges, and only from GET and HEAD", async () => {
  const headers = { "If-None-Match": '"a"', "If-Modified-Since": "x", "If-Match": '"a"', "If-Unmodified-Since": "x", "If-Range": '"a"', Range: "bytes=0-1", Accept: "text/html", Cookie: "a=b" };
  const cleaned = unconditional(new Request(`${SITE}/?x=1`, { method: "HEAD", headers }));
  assert.deepEqual([...cleaned.headers.keys()].sort(), ["accept", "cookie"]);
  assert.equal(cleaned.method, "HEAD");
  assert.equal(cleaned.url, `${SITE}/?x=1`);
  const plain = new Request(SITE, { headers: { Accept: "text/html" } });
  assert.equal(unconditional(plain), plain);
  const post = new Request(SITE, { method: "POST", body: "x", headers: { "If-Match": '"a"' } });
  assert.equal(unconditional(post), post);
});

test("CN12: nonces are distinct and valid in a policy", async () => {
  const nonces = Array.from({ length: 200 }, makeNonce);
  assert.equal(new Set(nonces).size, nonces.length);
  for (const nonce of nonces) assert.match(`'nonce-${nonce}'`, NONCE);
});
