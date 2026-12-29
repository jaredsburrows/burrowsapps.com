// Search engines and the markdown files: a copy of a page names that page as
// canonical, and a markdown file with no HTML page stays out of the index.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGES, formatLinks } from "../workers/agent-readiness/handler.ts";
import { publishedPaths, site } from "./support/static-site.ts";

const SITE = "https://burrowsapps.com";
const NO_HTML_PAGE = ["/auth.md", "/developers.md"];
// Read by agents through the skills index; its bytes are pinned by a digest.
const SKILL = "/.well-known/agent-skills/contact-burrows-applications/SKILL.md";

const get = (path: string, accept = "*/*"): Promise<Response> => site(new Request(`${SITE}${path}`, { headers: { Accept: accept } }));

test("MC1: each page's markdown file names the page's own canonical URL in its Link header", async () => {
  for (const [path, page] of Object.entries(PAGES)) {
    const html = await (await get(path, "text/html")).text();
    const canonical = html.match(/<link rel="canonical" href="([^"]+)">/)?.[1];
    assert.equal(canonical, `${SITE}${path}`);
    const file = await get(page.markdown);
    assert.equal(file.status, 200, page.markdown);
    assert.equal(file.headers.get("Link"), `<${canonical}>; rel="canonical"`, page.markdown);
    assert.equal(file.headers.get("X-Robots-Tag"), null, page.markdown);
  }
});

test("MC2: the markdown files with no HTML page are noindex and name no canonical", async () => {
  for (const path of NO_HTML_PAGE) {
    const file = await get(path);
    assert.equal(file.status, 200, path);
    assert.equal(file.headers.get("X-Robots-Tag"), "noindex", path);
    assert.equal(file.headers.get("Link"), null, path);
  }
});

test("MC3: every published markdown file is one or the other", async () => {
  const files = publishedPaths().filter((file) => file.endsWith(".md")).map((file) => `/${file}`);
  const copies = Object.values(PAGES).map((page) => page.markdown);
  assert.deepEqual(files.sort(), [...copies, ...NO_HTML_PAGE, SKILL].sort());
});

test("MC4: markdown negotiated at a page's own URL keeps that page's links and gains neither header", async () => {
  for (const [path, page] of Object.entries(PAGES)) {
    const response = await get(path, "text/markdown");
    assert.match(response.headers.get("Content-Type") ?? "", /^text\/markdown/, path);
    assert.equal(response.headers.get("Link"), formatLinks(page.links), path);
    assert.equal(response.headers.get("X-Robots-Tag"), null, path);
  }
});

test("MC5: no page and no other kind of file is noindex by header or carries a canonical one", async () => {
  for (const path of ["/", "/privacy.html", "/terms.html", "/robots.txt", "/sitemap.xml", "/static/js/home.js", "/.well-known/api-catalog"]) {
    const { headers } = await get(path);
    assert.equal(headers.get("X-Robots-Tag"), null, path);
    assert.ok(!(headers.get("Link") ?? "").includes("canonical"), path);
  }
});
