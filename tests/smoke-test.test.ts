// The smoke test in tests/smoke/, run against the emulated site. Nothing here
// leaves the machine: requests go to site(), or to a server on 127.0.0.1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { format, runChecks } from "./smoke/checks.ts";
import type { Result } from "./smoke/checks.ts";
import { guard, makeClient, nodeTransport } from "./smoke/client.ts";
import type { Transport } from "./smoke/client.ts";
import { HTML_PAGES } from "./support/pages.ts";
import { site } from "./support/static-site.ts";

const BASE = new URL("https://burrowsapps.com");
const NOW = Date.UTC(2026, 11, 28);
const emulatedAt = (now: number): Transport => (url, init) => site(new Request(url, init), undefined, now);
const emulated = emulatedAt(NOW);

type Change = (path: string, response: Response) => Response | Promise<Response>;
const run = (change: Change = (_path, response) => response, now = NOW): Promise<Result[]> =>
  runChecks(makeClient(BASE, { retryDelayMs: 0, transport: async (url, init) => change(url.pathname, await emulatedAt(now)(url, init)) }), now);
const failures = (results: Result[]): Result[] => results.filter(({ error }) => error !== null);

const setHeader = (response: Response, name: string, value: string): Response => {
  const headers = new Headers(response.headers);
  headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
};
const editHtml = async (response: Response, edit: (html: string, nonce: string) => string): Promise<Response> => {
  if (!(response.headers.get("Content-Type") ?? "").startsWith("text/html")) return response;
  const nonce = /'nonce-([^']+)'/.exec(response.headers.get("Content-Security-Policy") ?? "")?.[1] ?? "";
  return new Response(edit(await response.text(), nonce), { status: response.status, headers: response.headers });
};

test("SM1: the site in this repository passes every check, and every page is covered", async () => {
  const results = await run();
  assert.deepEqual(failures(results), []);
  for (const file of HTML_PAGES) {
    const name = file === "404.html" ? "missing page" : file === "index.html" ? "/" : `/${file}`;
    assert.ok(results.some((result) => result.name.startsWith(`${name}: `)), `${file} is not checked`);
  }
});

test("SM2: a script added at the edge with the header's nonce passes and is counted", async () => {
  const results = await run((_path, response) => editHtml(response, (html, nonce) => html.replace("</body>", `<script nonce="${nonce}">edge()</script></body>`)));
  assert.deepEqual(failures(results), []);
  const scripts = results.filter(({ name }) => name.endsWith("the policy allows every script"));
  assert.equal(scripts.length, HTML_PAGES.length);
  for (const { name, note } of scripts) assert.equal(note, "1 added at the edge", name);
});

const STATIC_NONCE = (response: Response): Response =>
  setHeader(response, "Content-Security-Policy", (response.headers.get("Content-Security-Policy") ?? "").replace(/'nonce-[^']+'/, "'nonce-same'"));

// wrangler dev rewrites the site's origin in response headers to its own, and
// leaves bodies alone.
const PREVIEW = new URL("http://localhost:8787");
const preview = (origin: string): Promise<Result[]> =>
  runChecks(
    makeClient(PREVIEW, {
      retryDelayMs: 0,
      transport: async (url, init) => {
        const response = await emulated(new URL(`${url.pathname}${url.search}`, BASE), init);
        const link = response.headers.get("Link");
        return link === null ? response : setHeader(response, "Link", link.replaceAll(BASE.origin, origin));
      },
    }),
    NOW,
  );

test("SM14: a local preview that puts its own origin in the headers passes, another origin does not", async () => {
  assert.deepEqual(failures(await preview(PREVIEW.origin)), []);
  assert.deepEqual(failures(await preview(BASE.origin)), []);
  const failed = failures(await preview("https://example.com"));
  assert.ok(failed.length > 0);
  for (const { name, error } of failed) {
    assert.match(name, /markdown for agents$/);
    assert.match(error ?? "", /does not name the page as canonical/);
  }
});

// One thing broken at a time, and the check that has to notice it.
const BROKEN: [string, Change, RegExp, RegExp][] = [
  ["an injected script without a nonce", (_p, r) => editHtml(r, (html) => html.replace("</body>", "<script>edge()</script></body>")), /allows every script/, /blocks an inline script/],
  ["an injected script with an old nonce", (_p, r) => editHtml(r, (html) => html.replace("</body>", '<script nonce="old">edge()</script></body>')), /allows every script/, /another nonce/],
  ["a script from a host the policy leaves out", (_p, r) => editHtml(r, (html) => html.replace("</body>", '<script src="https://cdn.example/x.js"></script></body>')), /allows every script/, /the policy blocks https/],
  ["a nonce that never changes", (_p, r) => STATIC_NONCE(r), /a new nonce every time/, /share a nonce/],
  ["a footer with an old year", (_p, r) => editHtml(r, (html) => html.replace(/(id="year">)\d{4}/, "$12001")), /^\/: the footer/, /shows 2001/],
  ["a page that may be cached", (p, r) => (p === "/" ? setHeader(r, "Cache-Control", "public, max-age=60") : r), /^\/: a new nonce/, /may be cached/],
  ["a page that is down", (p, r) => (p === "/privacy.html" ? new Response("x", { status: 503 }) : r), /^\/privacy\.html: served/, /answered 503/],
  ["a lost security header", (p, r) => (p === "/" ? setHeader(r, "X-Frame-Options", "SAMEORIGIN") : r), /^\/: served/, /X-Frame-Options/],
  ["a wrong canonical", (p, r) => (p === "/" ? editHtml(r, (html) => html.replace('rel="canonical" href="https://burrowsapps.com/"', 'rel="canonical" href="https://burrowsapps.com/x"')) : r), /^\/: served/, /canonical/],
  ["a stale markdown copy", (p, r) => (p === "/index.md" ? new Response("# old", { headers: r.headers }) : r), /^\/: markdown/, /differs/],
  ["a temporary redirect", (p, r) => (p === "/index" ? new Response(null, { status: 307, headers: r.headers }) : r), /^\/index is one 301/, /answered 307/],
  ["a redirect to another site", (p, r) => (p === "/privacy/" ? setHeader(r, "Location", "https://example.com/privacy.html?smoke=1") : r), /^\/privacy\/ is one 301/, /goes to/],
  ["a dead link", (p, r) => (p === "/" ? editHtml(r, (html) => html.replace("</body>", '<a href="/gone.html">x</a></body>')) : r), /every link/, /\/gone\.html on \/ answered 404/],
  ["a link to a missing section", (p, r) => (p === "/" ? editHtml(r, (html) => html.replace("</body>", '<a href="#gone">x</a></body>')) : r), /every link/, /#gone on \/ has no target/],
  ["a link to the contact endpoint", (p, r) => (p === "/" ? editHtml(r, (html) => html.replace("</body>", '<a href="/api/contact">x</a></body>')) : r), /every link/, /refused/],
  ["an empty sitemap", (p, r) => (p === "/sitemap.xml" ? new Response("<urlset/>") : r), /sitemap/, /homepage is missing/],
  ["robots.txt closed", (p, r) => (p === "/robots.txt" ? new Response("User-agent: *\nDisallow: /\nSitemap: https://burrowsapps.com/sitemap.xml") : r), /robots/, /disallows/],
  ["a published repository file", (p, r) => (p === "/.env" ? new Response("SECRET") : r), /not published/, /\/\.env answered 200/],
  ["an API answer with the page policy", (p, r) => (p === "/api/v1" ? setHeader(r, "Content-Security-Policy", "default-src 'self'") : r), /API: the index/, /another policy/],
  ["an API that is not ok", (p, r) => (p === "/api/v1/status" ? new Response('{"status":"down"}', { headers: r.headers }) : r), /API: status/, /down|equal/],
  ["an MCP error", (p, r) => (p === "/mcp" ? new Response('{"jsonrpc":"2.0","id":1,"error":{"code":-32603}}', { headers: r.headers }) : r), /MCP/, /-32603/],
  ["an A2A answer without a message", (p, r) => (p === "/a2a" ? new Response('{"jsonrpc":"2.0","id":1,"result":{}}', { headers: r.headers }) : r), /A2A/, /no message/],
  ["a bot challenge", (_p, r) => setHeader(r, "cf-mitigated", "challenge"), /sitemap/, /bot challenge/],
];

for (const [label, change, check, reason] of BROKEN) {
  test(`SM3: ${label} fails its check`, async () => {
    const failed = failures(await run(change));
    const found = failed.find(({ name }) => check.test(name));
    assert.ok(found, `no failure matches ${check}: ${JSON.stringify(failed)}`);
    assert.match(found.error ?? "", reason);
  });
}

test("SM4: security.txt fails two weeks before it expires", async () => {
  const at = async (iso: string) => failures(await run(undefined, Date.parse(iso))).map(({ name }) => name);
  assert.deepEqual(await at("2027-05-01T00:00:00Z"), []);
  assert.deepEqual(await at("2027-05-10T00:00:00Z"), ["security.txt has not expired"]);
});

test("SM5: the guard refuses the contact endpoint in every spelling and method", async () => {
  const spellings = ["/api/contact", "/api/contact/", "/api/contact?x=1", "/API/Contact", "//api//contact", "/api/%63ontact", "/api%2Fcontact", "/api/%2563ontact", "/x/../api/contact", "/x%2F..%2Fapi/contact", "/api/contact-us", "/api\\contact", "/x%3F%2F..%2Fapi/contact", "/x%23/..%2fapi/contact", "/x%253F/..%2fapi/contact"];
  for (const spelling of spellings) {
    for (const method of ["GET", "HEAD", "POST", "OPTIONS"]) {
      const url = new URL(`${BASE.origin}${spelling}`);
      assert.throws(() => guard(url, BASE, method), /refused/, `${method} ${spelling}`);
    }
  }
});

test("SM6: the guard allows reads on the site and POST only to the two read-only endpoints", async () => {
  for (const [method, path] of [["GET", "/"], ["HEAD", "/api/v1"], ["GET", "/a%20b"], ["POST", "/mcp"], ["POST", "/a2a"]]) guard(new URL(path, BASE), BASE, method);
  for (const [method, path] of [["POST", "/"], ["POST", "/api/v1"], ["PUT", "/mcp"], ["DELETE", "/"], ["GET", "https://example.com/"], ["GET", "http://burrowsapps.com/"], ["GET", "/%E0%A4%A"]]) {
    assert.throws(() => guard(new URL(path, BASE), BASE, method), /refused/, `${method} ${path}`);
  }
});

test("SM7: a refused request never reaches the network, and a full run never asks for the endpoint", async () => {
  const asked: string[] = [];
  const client = makeClient(BASE, { transport: async (url, init) => (asked.push(`${init.method} ${url.pathname}`), emulated(url, init)) });
  await assert.rejects(client.send("/api/contact", { method: "POST", body: "{}" }), /refused/);
  assert.deepEqual(asked, []);
  await runChecks(client, NOW);
  assert.ok(asked.length > 20);
  assert.deepEqual(asked.filter((entry) => entry.includes("/api/contact")), []);
  assert.deepEqual([...new Set(asked.filter((entry) => entry.startsWith("POST")))].sort(), ["POST /a2a", "POST /mcp"]);
});

test("SM8: one retry after a network error or a 5xx, none after a 4xx, and no more than one", async () => {
  const attempts = async (outcomes: (number | Error)[]): Promise<{ calls: number; status: number | null }> => {
    let calls = 0;
    const transport: Transport = async () => {
      const outcome = outcomes[Math.min(calls, outcomes.length - 1)];
      calls += 1;
      if (outcome instanceof Error) throw outcome;
      return new Response("x", { status: outcome });
    };
    const status = await makeClient(BASE, { transport, retryDelayMs: 0 }).send("/").then((answer) => answer.status, () => null);
    return { calls, status };
  };
  assert.deepEqual(await attempts([200]), { calls: 1, status: 200 });
  assert.deepEqual(await attempts([404]), { calls: 1, status: 404 });
  assert.deepEqual(await attempts([new Error("reset"), 200]), { calls: 2, status: 200 });
  assert.deepEqual(await attempts([502, 200]), { calls: 2, status: 200 });
  assert.deepEqual(await attempts([502]), { calls: 2, status: 502 });
  assert.deepEqual(await attempts([new Error("reset")]), { calls: 2, status: null });
});

// A server on this machine, closed again whatever the test does.
async function withServer(answer: (request: IncomingMessage) => { status: number; body: string } | null, use: (base: URL) => Promise<void>): Promise<void> {
  const server = createServer((request, response) => {
    const reply = answer(request);
    if (reply) response.writeHead(reply.status, { "Content-Type": "text/plain", Location: "/elsewhere" }).end(reply.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await use(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test("SM9: the transport sends navigation headers and a body as given and follows no redirect", async () => {
  const seen: IncomingMessage[] = [];
  await withServer((request) => (seen.push(request), { status: 301, body: "moved" }), async (base) => {
    const response = await nodeTransport(new URL("/x?y=1", base), { headers: { "Sec-Fetch-Mode": "navigate" } });
    assert.equal(response.status, 301);
    assert.equal(response.headers.get("Location"), "/elsewhere");
    assert.equal(await response.text(), "moved");
    await nodeTransport(new URL("/mcp", base), { method: "POST", body: "{}" });
  });
  assert.deepEqual(seen.map(({ method, url }) => `${method} ${url}`), ["GET /x?y=1", "POST /mcp"]);
  assert.equal(seen[0].headers["sec-fetch-mode"], "navigate");
});

test("SM10: a server that never answers times out", async () => {
  await withServer(() => null, async (base) => {
    await assert.rejects(makeClient(base, { timeoutMs: 50, retryDelayMs: 0 }).send("/"), /abort|timeout/i);
  });
});

test("SM11: the report has one line per check and a count", async () => {
  const text = format([{ name: "a", error: null, note: "3 pages" }, { name: "b", error: null, note: "" }, { name: "c", error: "broke", note: "" }]);
  assert.equal(text, "ok    a (3 pages)\nok    b\nFAIL  c: broke\n\n2 passed, 1 failed");
});

const workflow = await readFile(new URL("../.github/workflows/smoke.yml", import.meta.url), "utf8");
const build = await readFile(new URL("../.github/workflows/build.yml", import.meta.url), "utf8");

test("SM12: the workflow runs daily and by hand only, read-only, without secrets", async () => {
  const triggers = workflow.slice(workflow.indexOf("\non:\n") + 5, workflow.indexOf("\npermissions:"));
  assert.deepEqual([...triggers.matchAll(/^ {2}(\w+):/gm)].map(([, name]) => name), ["schedule", "workflow_dispatch"]);
  assert.match(triggers, /- cron: "\d+ \d+ \* \* \*"/);
  assert.match(workflow, /^permissions:\n {2}contents: read$/m);
  assert.equal(workflow.split("permissions:").length, 2);
  assert.ok(!workflow.includes("secrets."));
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /timeout-minutes: \d+/);
  assert.match(workflow, /run: node tests\/smoke\/run\.ts$/m);
});

test("SM13: the workflow pins its actions and Node as the build workflow does", async () => {
  const pins = (text: string): string[] => [...text.matchAll(/uses: (\S+)/g)].map(([, action]) => action);
  assert.equal(pins(workflow).length, 2);
  for (const pin of pins(workflow)) assert.ok(pins(build).includes(pin), pin);
  const node = (text: string) => /NODE_VERSION: (\d+)/.exec(text)?.[1];
  assert.equal(node(workflow), node(build));
});
