import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGES, REDIRECTS, redirectFor } from "../workers/agent-readiness/handler.ts";
import { route } from "../workers/agent-readiness/router.ts";
import { BROWSER_ACCEPT, makeBaseEnv, makeDeps } from "../workers/agent-readiness/testing.ts";

const SITE = "https://burrowsapps.com";
const EXPECTED = { "/privacy": "/privacy.html", "/terms": "/terms.html" };
const READS = ["GET", "HEAD"];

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
