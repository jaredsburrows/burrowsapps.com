import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PAGES, REDIRECTS, redirectFor } from "../workers/agent-readiness/handler.ts";
import { route } from "../workers/agent-readiness/router.ts";
import { BROWSER_ACCEPT, makeBaseEnv, makeDeps } from "../workers/agent-readiness/testing.ts";
import { assetFetch, publishedPaths, runsWorkerFirst, site } from "./support/static-site.ts";

const REPO = new URL("../", import.meta.url);
const SITE = "https://burrowsapps.com";
const EXPECTED = { "/privacy": "/privacy.html", "/terms": "/terms.html" };
const READS = ["GET", "HEAD"];
const MAX_HOPS = 5;

const ask = (path: string, method = "GET", accept = BROWSER_ACCEPT): Request =>
  new Request(`${SITE}${path}`, { method, headers: { Accept: accept } });

test("R1. every page served at another path has a redirect from that path", async () => {
  assert.deepEqual(REDIRECTS, EXPECTED);
  for (const [path, page] of Object.entries(PAGES)) {
    if (page.asset !== path) assert.equal(REDIRECTS[page.asset], path);
  }
  assert.ok(!Object.hasOwn(REDIRECTS, "/"));
});

test("R2. a GET or HEAD of an extensionless page path is a 301 that keeps the query string", async () => {
  for (const [path, target] of Object.entries(EXPECTED)) {
    for (const method of READS) {
      for (const query of ["", "?utm_source=x&a=1"]) {
        const response = redirectFor(ask(`${path}${query}`, method));
        const label = `${method} ${path}${query}`;
        assert.ok(response, label);
        assert.equal(response.status, 301, label);
        assert.equal(response.headers.get("Location"), `${target}${query}`, label);
        assert.equal(response.headers.get("Cache-Control"), "public, max-age=3600", label);
        assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff", label);
        assert.equal(response.body, null, label);
        assert.equal(response.headers.get("Vary"), null, label);
        assert.equal(response.headers.get("Link"), null, label);
      }
    }
  }
});

test("R3. other methods and other paths are not redirected", async () => {
  for (const path of Object.keys(EXPECTED)) {
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
      assert.equal(redirectFor(ask(path, method)), null, `${method} ${path}`);
    }
  }
  for (const path of ["/", "/privacy.html", "/terms.html", "/privacy/", "/PRIVACY", "/privacy.md", "/privacy/x", "/terms.htm", "/404"]) {
    assert.equal(redirectFor(ask(path)), null, path);
  }
});

test("R4. the router redirects before it reads a file, arms the fallback, or logs", async () => {
  for (const accept of [BROWSER_ACCEPT, "text/markdown"]) {
    const deps = makeDeps();
    const response = await route(ask("/privacy", "GET", accept), makeBaseEnv(), deps);
    assert.equal(response.status, 301);
    assert.equal(response.headers.get("Location"), "/privacy.html");
    assert.equal(deps.originCalls.length, 0);
    assert.equal(deps.passThroughCalls, 0);
    assert.deepEqual(deps.logs, []);
  }
});

test("R5. the site redirects both paths for every Accept header and refuses other methods", async () => {
  for (const [path, target] of Object.entries(EXPECTED)) {
    for (const method of READS) {
      for (const accept of [BROWSER_ACCEPT, "text/markdown"]) {
        for (const query of ["", "?utm_source=x&a=1"]) {
          const response = await site(ask(`${path}${query}`, method, accept));
          const label = `${method} ${path}${query} (${accept})`;
          assert.equal(response.status, 301, label);
          assert.equal(response.headers.get("Location"), `${target}${query}`, label);
        }
      }
    }
    assert.equal((await site(ask(path, "POST"))).status, 405, `POST ${path}`);
  }
});

// Follows redirects from a path to its final answer. The asset router redirects
// "/privacy.html" to "/privacy", so a page that stops running the Worker first
// would loop; giving up turns that into a failure instead of a hang.
async function follow(path: string): Promise<{ response: Response; path: string; hops: number }> {
  let url = new URL(path, SITE);
  for (let hops = 0; hops <= MAX_HOPS; hops += 1) {
    const response = await site(ask(`${url.pathname}${url.search}`));
    const location = response.headers.get("Location");
    if (location === null) return { response, path: url.pathname, hops };
    url = new URL(location, url);
  }
  throw new Error(`${path}: gave up after ${MAX_HOPS} hops`);
}

test("R6. every spelling of a legal page's address ends at its canonical URL, with no loop", async () => {
  const hopsFrom = {
    "/privacy": 1, "/privacy.html": 0, "/privacy/": 2,
    "/terms": 1, "/terms.html": 0, "/terms/": 2,
  };
  for (const [start, hops] of Object.entries(hopsFrom)) {
    const end = await follow(start);
    assert.equal(end.response.status, 200, start);
    assert.match(end.response.headers.get("Content-Type") ?? "", /^text\/html/, start);
    assert.equal(end.hops, hops, start);
    const canonical = (await end.response.text()).match(/<link rel="canonical" href="([^"]+)">/);
    assert.ok(canonical, `${start}: no canonical link`);
    assert.equal(end.path, new URL(canonical[1]).pathname, start);
  }
});

test("R7. the pages themselves are served as before, read at the path that redirects visitors", async () => {
  for (const [asset, path] of Object.entries(EXPECTED)) {
    const page = await site(ask(path));
    assert.equal(page.status, 200, path);
    assert.match(page.headers.get("Link") ?? "", /; rel="alternate"; type="text\/markdown"/, path);
    assert.equal(await page.text(), await readFile(new URL(`.${path}`, REPO), "utf8"), path);

    const markdown = await site(ask(path, "GET", "text/markdown"));
    assert.equal(markdown.status, 200, path);
    assert.match(markdown.headers.get("Content-Type") ?? "", /^text\/markdown/, path);

    const reads: { path: string; status: number }[] = [];
    const deps = makeDeps();
    deps.setOrigin(async (request) => {
      const response = await assetFetch(request);
      reads.push({ path: new URL(request.url).pathname, status: response.status });
      return response;
    });
    await route(ask(path), makeBaseEnv(), deps);
    assert.deepEqual(reads[0], { path: asset, status: 200 }, path);
  }
});

test("R8. every page and every path that redirects to one runs the Worker first", async () => {
  for (const path of [...Object.keys(REDIRECTS), ...Object.keys(PAGES)]) assert.ok(runsWorkerFirst(path), path);
  for (const path of ["/privacy/", "/terms/"]) assert.ok(!runsWorkerFirst(path), path);
});

test("R9. no published text file links a page by its extensionless path", async () => {
  const name = (file: string): string => file.slice(file.lastIndexOf("/") + 1);
  const files = publishedPaths().filter((file) => /\.(?:html|md|json|xml|txt)$/.test(file) || !name(file).includes("."));
  for (const file of ["404.html", "privacy.md", "sitemap.xml", ".well-known/api-catalog"]) assert.ok(files.includes(file), file);
  // "/privacy" after the site's host or an opening delimiter, and not
  // continued by ".html", ".md", or more of a word.
  const barePath = /(?:burrowsapps\.com|["(<])\/(?:privacy|terms)(?![\w.-])/;
  for (const file of files) assert.doesNotMatch(await readFile(new URL(file, REPO), "utf8"), barePath, file);
});
