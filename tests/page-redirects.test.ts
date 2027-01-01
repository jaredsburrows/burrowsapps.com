// Every other spelling of a page's address, answered by the Worker with one
// 301 to the page's public URL. The asset router alone answers "/index.html"
// and "/index" with a temporary redirect, and "/privacy/" with one to
// "/privacy", which was a second hop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PAGES, REDIRECTS } from "../workers/agent-readiness/handler.ts";
import { route } from "../workers/agent-readiness/router.ts";
import { BROWSER_ACCEPT, makeBaseEnv, makeDeps } from "../workers/agent-readiness/testing.ts";
import { assetFetch, runsWorkerFirst, site } from "./support/static-site.ts";

const SITE = "https://burrowsapps.com";
const SPELLINGS: Readonly<Record<string, string>> = {
  "/index.html": "/",
  "/index": "/",
  "/privacy/": "/privacy.html",
  "/terms/": "/terms.html",
};
// The markdown copy of the removed developers page leads to the file that
// describes the same endpoints. The page's own addresses are gone (PR6).
const REMOVED: Readonly<Record<string, string>> = {
  "/developers.md": "/auth.md",
};

const ask = (path: string, init: RequestInit = {}): Request =>
  new Request(`${SITE}${path}`, { ...init, headers: { Accept: BROWSER_ACCEPT, "Sec-Fetch-Mode": "navigate", ...init.headers } });

test("PR1: each spelling is one 301 to a page that answers 200, with the query string kept", async () => {
  for (const [from, to] of Object.entries({ ...SPELLINGS, ...REMOVED })) {
    for (const method of ["GET", "HEAD"]) {
      for (const query of ["", "?utm_source=x&a=1", "?next=//example.com"]) {
        const label = `${method} ${from}${query}`;
        const response = await site(ask(`${from}${query}`, { method }));
        assert.equal(response.status, 301, label);
        assert.equal(response.headers.get("Location"), `${to}${query}`, label);
        assert.equal(response.headers.get("Cache-Control"), "public, max-age=3600", label);
        assert.equal((await site(ask(`${to}${query}`, { method }))).status, 200, label);
      }
    }
  }
});

test("PR2: a client that asks for markdown is redirected too, then gets markdown", async () => {
  for (const [from, to] of Object.entries({ ...SPELLINGS, ...REMOVED })) {
    const headers = { Accept: "text/markdown" };
    assert.equal((await site(ask(from, { headers }))).headers.get("Location"), to, from);
    assert.match((await site(ask(to, { headers }))).headers.get("Content-Type") ?? "", /^text\/markdown/, from);
  }
});

test("PR3: every page has both of its other spellings, none is itself a page, and each runs the Worker first", async () => {
  for (const [path, page] of Object.entries(PAGES)) {
    const spellings = path === "/" ? ["/index.html", "/index"] : [page.asset, `${page.asset}/`];
    for (const spelling of spellings) assert.equal(REDIRECTS[spelling], path, spelling);
  }
  for (const [from, to] of Object.entries(REDIRECTS)) {
    assert.ok(!Object.hasOwn(PAGES, from), `${from} is a page and would redirect to itself`);
    assert.ok(!Object.hasOwn(REDIRECTS, to), `${from} takes two hops`);
    assert.ok(runsWorkerFirst(from), `${from} is not in run_worker_first`);
  }
});

test("PR4: the homepage is read at \"/\", which the asset router serves without a redirect", async () => {
  const reads: [string, number][] = [];
  const deps = makeDeps();
  deps.setOrigin(async (request) => {
    const response = await assetFetch(request);
    reads.push([new URL(request.url).pathname, response.status]);
    return response;
  });
  const response = await route(ask("/"), makeBaseEnv(), deps);
  assert.deepEqual(reads, [["/", 200]]);
  assert.equal(await response.text(), await readFile(new URL("../index.html", import.meta.url), "utf8"));
});

test("PR5: other methods are still refused, and paths that only look alike are not redirected", async () => {
  for (const path of Object.keys(SPELLINGS)) {
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
      assert.equal((await site(ask(path, { method }))).status, 405, `${method} ${path}`);
    }
  }
  for (const path of Object.keys(REMOVED)) assert.equal((await site(ask(path, { method: "POST" }))).status, 404, `POST ${path}`);
  for (const path of ["/INDEX.html", "/index.htm", "/indexes", "/privacy/x", "/terms/index.html", "/Terms/"]) {
    const response = await site(ask(path));
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("Location"), null, path);
  }
});

test("PR6: the removed developers page is a 404 at each of its addresses, not a redirect", async () => {
  for (const path of ["/developers", "/developers/", "/developers.html"]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await site(ask(path, { method }));
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.equal(response.headers.get("Location"), null, `${method} ${path}`);
    }
  }
});
