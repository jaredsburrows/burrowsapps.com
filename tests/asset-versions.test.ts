// K: every style and script URL in the pages carries the hash of the file it
// names, so a browser may keep the file for as long as _headers allows and
// still load the new one as soon as a page names it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  assetReferenceProblems,
  assetReferences,
  assetVersion,
  stampAssetVersions,
  VERSIONED_FOLDERS,
  versionedUrl,
  versionOf,
} from "./support/asset-versions.ts";
import { HTML_PAGES } from "./support/pages.ts";
import { PUBLISHED_FILES } from "./support/published-files.ts";
import { headerRules, isPublished, site } from "./support/static-site.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

const TO_FIX = "run node tests/support/write-asset-versions.ts and commit the pages";

const YEAR = "public, max-age=31536000, immutable";
const MONTH = "public, max-age=2592000";
const get = (path: string): Promise<Response> => site(new Request(`https://burrowsapps.com${path}`));

// The value of an attribute in an opening tag, or null when it has none.
const attributeOf = (tag: string, name: string): string | null =>
  (tag.match(new RegExp(`\\s${name}="([^"]*)"`, "i")) ?? [])[1] ?? null;

const scriptTags = (html: string): string[] => [...html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => tag);

test("K1: every style and script URL on every page names a published file and carries its hash", async () => {
  for (const page of HTML_PAGES) {
    const references = assetReferences(await read(page));
    assert.ok(references.length > 0, `${page} loads no style or script`);
    for (const { path, query } of references) {
      const file = path.slice(1);
      assert.ok(isPublished(file), `${page} loads ${path}, which is not a published file`);
      assert.equal(query, `v=${assetVersion(file)}`, `${page}: the version of ${path} is missing or stale: ${TO_FIX}`);
    }
  }
});

test("K2: every page is exactly what the version script writes", async () => {
  for (const page of HTML_PAGES) {
    const html = await read(page);
    assert.ok(stampAssetVersions(html) === html, `${page} is out of date: ${TO_FIX}`);
  }
});

test("K3: stamping ignores the version already there, and stamping twice changes nothing", async () => {
  const html = await read("index.html");
  for (const replacement of ["?v=stale", ""]) {
    const changed = html.replace(/\?v=[^"]*/g, replacement);
    assert.notEqual(changed, html, "index.html has no version to replace");
    const stamped = stampAssetVersions(changed);
    assert.ok(stamped === html, `with "${replacement}" in place of each version, index.html is not restored: ${TO_FIX}`);
    assert.ok(stampAssetVersions(stamped) === stamped, "stamping a second time changed the page");
  }
});

test("K3: stamping keeps a fragment, leaves other URLs alone, and rejects a file that does not exist", async () => {
  const version = assetVersion("static/js/year.js");
  assert.equal(
    stampAssetVersions('<script src="/static/js/year.js?old=1#part"></script>'),
    `<script src="/static/js/year.js?v=${version}#part"></script>`,
  );
  const others = '<img src="/static/img/og.jpg"><script src="https://example.com/static/js/year.js"></script>';
  assert.equal(stampAssetVersions(others), others);
  assert.throws(() => stampAssetVersions('<script src="/static/js/missing.js"></script>'), /\/static\/js\/missing\.js/);
});

test("K4: no page loads a same-origin style or script from outside the versioned folders", async () => {
  for (const page of HTML_PAGES) {
    const html = await read(page);
    const scripts = scriptTags(html).map((tag) => attributeOf(tag, "src"));
    const styles = [...html.matchAll(/<link\b[^>]*>/gi)]
      .map(([tag]) => tag)
      .filter((tag) => attributeOf(tag, "rel") === "stylesheet")
      .map((tag) => attributeOf(tag, "href"));
    for (const url of [...scripts, ...styles]) {
      if (url === null || !url.startsWith("/") || url.startsWith("//")) continue;
      assert.ok(
        VERSIONED_FOLDERS.some((folder) => url.startsWith(folder)),
        `${page} loads ${url}, which is in none of ${VERSIONED_FOLDERS.join(", ")}`,
      );
    }
  }
});

test("K5: a version is ten hexadecimal characters taken from the bytes of the file", async () => {
  assert.match(versionOf("a"), /^[0-9a-f]{10}$/);
  assert.notEqual(versionOf("a"), versionOf("b"));
  assert.equal(assetVersion("static/js/year.js"), versionOf(await readFile(new URL("static/js/year.js", REPO))));
});

test("K6: every same-origin script is deferred, and home.js runs before year.js", async () => {
  for (const page of HTML_PAGES) {
    const own = scriptTags(await read(page)).filter((tag) => (attributeOf(tag, "src") ?? "").startsWith("/static/"));
    assert.ok(own.length > 0, `${page} loads no script of its own`);
    for (const tag of own) {
      assert.match(tag, /\sdefer(?=[\s>])/, `${page}: ${tag} blocks the parser`);
      assert.doesNotMatch(tag, /\sasync(?=[\s>=])/, `${page}: ${tag} runs in no fixed order`);
    }
  }
  const scripts = assetReferences(await read("index.html"))
    .filter(({ attribute }) => attribute === "src")
    .map(({ path }) => path);
  assert.deepEqual(scripts, ["/static/js/home.js", "/static/js/year.js"]);
});

test("K7: every published style and script is loaded by at least one page", async () => {
  const pages = await Promise.all(HTML_PAGES.map(async (page) => assetReferences(await read(page))));
  const loaded = new Set(pages.flat().map(({ path }) => path));
  const published = PUBLISHED_FILES.map((file) => `/${file}`).filter((path) =>
    VERSIONED_FOLDERS.some((folder) => path.startsWith(folder)),
  );
  assert.ok(published.length > 0, "no style or script is published");
  for (const path of published) assert.ok(loaded.has(path), `${path} is published, but no page loads it`);
});

test("K8: styles and scripts are kept for a year, images for a month, and pages for no time", async () => {
  for (const pattern of ["/static/css/*", "/static/js/*"]) {
    const rules = headerRules().filter((rule) => rule.pattern === pattern);
    assert.equal(rules.length, 1, `_headers needs exactly one rule for ${pattern}`);
    const lifetimes = rules[0].headers.filter(([name]) => name === "Cache-Control").map(([, value]) => value);
    assert.deepEqual(lifetimes, [YEAR], pattern);
  }
  const references = assetReferences(await read("index.html"));
  assert.ok(references.length > 0, "index.html loads no style or script");
  for (const { path, query } of references) {
    const type = path.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8";
    // A rule matches the path alone, so the URL without its version gets the same lifetime.
    for (const url of [`${path}?${query}`, path]) {
      const response = await get(url);
      assert.equal(response.status, 200, url);
      assert.equal(response.headers.get("Cache-Control"), YEAR, url);
      assert.equal(response.headers.get("Content-Type"), type, url);
    }
  }
  for (const path of ["/static/img/og.jpg", "/favicon.ico"]) {
    assert.equal((await get(path)).headers.get("Cache-Control"), MONTH, path);
  }
  assert.equal((await get("/")).headers.get("Cache-Control"), "public, max-age=0, must-revalidate");
});

test("K9: every page writes each same-origin style and script URL the way the version script does", async () => {
  for (const page of HTML_PAGES) {
    assert.deepEqual(assetReferenceProblems(page, await read(page)), [], `${page}: ${TO_FIX}`);
  }
});

// References that could leave browsers on an old file for a year. The version
// script does not recognize most of these forms, so it would never update them.
const YEAR_URL = versionedUrl("static/js/year.js");
const UNSAFE_REFERENCES: [form: string, tag: string, reference: string][] = [
  ["single-quoted", "<script src='/static/js/year.js'></script>", "src='/static/js/year.js'"],
  ["unquoted", "<script src=/static/js/year.js></script>", "src=/static/js/year.js"],
  ["relative", '<script src="static/js/year.js"></script>', 'src="static/js/year.js"'],
  ["dot-relative", '<script src="./static/js/year.js"></script>', 'src="./static/js/year.js"'],
  [
    "absolute same-origin",
    '<script src="https://burrowsapps.com/static/js/year.js"></script>',
    'src="https://burrowsapps.com/static/js/year.js"',
  ],
  ["protocol-relative", '<script src="//burrowsapps.com/static/js/year.js"></script>', 'src="//burrowsapps.com/static/js/year.js"'],
  ["single-quoted with the right version", `<script src='${YEAR_URL}'></script>`, `src='${YEAR_URL}'`],
  ["uppercase", `<SCRIPT DEFER SRC="${YEAR_URL}"></SCRIPT>`, `SRC="${YEAR_URL}"`],
  ["spaced over two lines", `<script\n  src = "${YEAR_URL}"></script>`, `src = "${YEAR_URL}"`],
  ["single-quoted stylesheet", "<link href='/static/css/home.css' rel='stylesheet'>", "href='/static/css/home.css'"],
  ["unquoted stylesheet", "<link rel=stylesheet href=static/css/home.css>", "href=static/css/home.css"],
  ["preloaded style", "<link rel=preload as=style href='/static/css/home.css'>", "href='/static/css/home.css'"],
  ["unversioned", '<script src="/static/js/year.js"></script>', 'src="/static/js/year.js"'],
  ["stale", '<script src="/static/js/year.js?v=0000000000"></script>', 'src="/static/js/year.js?v=0000000000"'],
  ["missing file", '<script src="/static/js/missing.js"></script>', 'src="/static/js/missing.js"'],
  ["outside the versioned folders", '<script src="/other.js"></script>', 'src="/other.js"'],
];

for (const [form, tag, reference] of UNSAFE_REFERENCES) {
  test(`K9: a reference that is ${form} is rejected, even beside a correct one`, () => {
    const problems = assetReferenceProblems("404.html", `<script src="${YEAR_URL}" defer></script>\n${tag}`);
    assert.equal(problems.length, 1, `${tag} gave ${JSON.stringify(problems)}`);
    assert.ok(problems[0].startsWith(`404.html loads ${reference}, `), problems[0]);
  });
}

test("K9: correct references, other hosts, and links that load no style or script are left alone", () => {
  const html = `
    <!-- the page's <link> and <script> tags aren't in any order -->
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>
    <script src='https://challenges.cloudflare.com/turnstile/v0/api.js' async defer></script>
    <script src=//example.com/static/js/year.js></script>
    <script>j.src='/static/js/year.js';</script>
    <script data-src="/static/js/year.js"></script>
    <link rel="canonical" href="https://burrowsapps.com/">
    <link rel='icon' href='/favicon.ico'>
    <link rel="stylesheet" href="${versionedUrl("static/css/home.css")}" type="text/css">
    <script src="${YEAR_URL}" defer></script>
    <script defer src="${YEAR_URL}#part"></script>`;
  assert.deepEqual(assetReferenceProblems("index.html", html), []);
});
