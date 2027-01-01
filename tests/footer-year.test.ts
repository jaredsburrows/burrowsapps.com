// The copyright year the Worker writes into every page, for crawlers and
// visitors without JavaScript (tests/year.test.ts covers the browser script).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { BROWSER_ACCEPT } from "../workers/agent-readiness/testing.ts";
import { htmlWithYear, withYear } from "../workers/agent-readiness/year.ts";
import { HTML_PAGES } from "./support/pages.ts";
import { site } from "./support/static-site.ts";

const SITE = "https://burrowsapps.com";
const YEAR = /<span id="year">(\d{4})<\/span>/;
const at = (year: number): number => Date.UTC(year, 5, 1);
const ask = (path: string, init: RequestInit = {}): Request =>
  new Request(`${SITE}${path}`, { ...init, headers: { Accept: BROWSER_ACCEPT, "Sec-Fetch-Mode": "navigate" } });

for (const file of HTML_PAGES) {
  const path = file === "404.html" ? "/no-such-page" : file === "index.html" ? "/" : `/${file}`;
  test(`FY1: ${path} is served with the current year and nothing else changed`, async () => {
    const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    const response = await site(ask(path), undefined, at(2031));
    assert.equal(response.status, file === "404.html" ? 404 : 200);
    assert.match(response.headers.get("Content-Security-Policy") ?? "", /'nonce-/);
    assert.equal(await response.text(), source.replace(YEAR, '<span id="year">2031</span>'));
  });
}

test("FY2: the year changes at midnight UTC on January 1", () => {
  const html = '<span id="year">2026</span>';
  assert.equal(htmlWithYear(html, Date.UTC(2027, 0, 1) - 1), html);
  assert.equal(htmlWithYear(html, Date.UTC(2027, 0, 1)), '<span id="year">2027</span>');
});

test("FY3: the year never moves backward, and other years in a page stay", () => {
  const html = 'Founded 2012. <span id="year">2026</span> Revised 2026.';
  assert.equal(htmlWithYear(html, 0), html);
  assert.equal(htmlWithYear(html, at(2030)), 'Founded 2012. <span id="year">2030</span> Revised 2026.');
  assert.equal(htmlWithYear("<p>2026</p>", at(2030)), "<p>2026</p>");
});

test("FY4: HEAD, a 304, and anything that is not HTML are returned as they are", async () => {
  const make = (type: string, status = 200): Response =>
    new Response(status === 304 ? null : '<span id="year">2026</span>', { status, headers: { "Content-Type": type } });
  const cases: [Request, Response][] = [
    [ask("/", { method: "HEAD" }), make("text/html")],
    [ask("/"), make("text/html", 304)],
    [ask("/"), make("text/markdown; charset=utf-8")],
    [ask("/"), make("text/htmlx")],
  ];
  for (const [request, response] of cases) assert.equal(await withYear(request, response, at(2030)), response);
});
