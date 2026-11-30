// Guards that hold for every HTML page of the site at once: the shared list of
// pages agrees with what is published, indexed, and validated in CI, and the
// legal pages state a revision date that the sitemap repeats.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { textOf } from "./support/html-text.ts";
import { HTML_PAGES, LEGAL_PAGES } from "./support/pages.ts";
import { PUBLISHED_FILES } from "./support/published-files.ts";
import { resolveSiteUrl } from "./support/site-map.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

const robotsOf = (html: string): string => {
  const match = html.match(/<meta name="robots" content="([^"]+)">/);
  assert.ok(match, "no robots meta");
  return match[1];
};

const canonicalsOf = (html: string): string[] =>
  [...html.matchAll(/<link rel="canonical" href="([^"]+)">/g)].map(([, href]) => href);

// Each <url> of sitemap.xml as its <loc> and the date part of its <lastmod>.
const sitemapEntries = async (): Promise<{ loc: string; date: string }[]> =>
  [...(await read("sitemap.xml")).matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, body]) => {
    const loc = body.match(/<loc>([^<]+)<\/loc>/);
    const lastmod = body.match(/<lastmod>(\d{4}-\d{2}-\d{2})T[^<]*<\/lastmod>/);
    assert.ok(loc && lastmod, `a sitemap entry lacks <loc> or <lastmod>: ${body}`);
    return { loc: loc[1], date: lastmod[1] };
  });

const MONTHS = [
  "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
  "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER",
];

// P: the page list.

test("P1: HTML_PAGES lists exactly the published .html files", async () => {
  assert.deepEqual(
    [...HTML_PAGES].sort(),
    PUBLISHED_FILES.filter((file) => file.endsWith(".html")).sort(),
  );
});

test("P2: the sitemap lists exactly the canonical URLs of the indexable pages, and each resolves", async () => {
  const canonicals = new Set<string>();
  for (const page of HTML_PAGES) {
    const html = await read(page);
    const robots = robotsOf(html);
    const links = canonicalsOf(html);
    if (robots === "index, follow") {
      assert.equal(links.length, 1, `${page} needs exactly one canonical link`);
      canonicals.add(links[0]);
    } else {
      assert.match(robots, /\bnoindex\b/, `${page} has an unexpected robots value`);
      assert.deepEqual(links, [], `${page} is noindex and must have no canonical link`);
    }
  }
  const locs = (await sitemapEntries()).map(({ loc }) => loc);
  assert.equal(new Set(locs).size, locs.length, "the sitemap lists a URL twice");
  assert.deepEqual(new Set(locs), canonicals);
  for (const loc of locs) assert.ok(resolveSiteUrl(loc), `${loc} does not resolve`);
});

test("P3: the vnu step in CI checks exactly the pages in HTML_PAGES", async () => {
  const workflow = await read(".github/workflows/build.yml");
  const lines = workflow.split("\n").filter((line) => line.includes("vnu.jar "));
  assert.equal(lines.length, 1, "expected one vnu command");
  const files = lines[0].trim().split(/\s+/).filter((word) => word.endsWith(".html"));
  assert.deepEqual([...files].sort(), [...HTML_PAGES].sort());
});

test("P4: every legal page shows its revision date, and the sitemap repeats it", async () => {
  const entries = await sitemapEntries();
  for (const page of LEGAL_PAGES) {
    const html = await read(page);
    assert.match(html, /<div class="eyebrow">LEGAL<\/div>/, `${page} has no LEGAL eyebrow`);
    const headings = [...html.matchAll(/<h1>([\s\S]*?)<\/h1>/g)].map(([, inner]) => textOf(inner));
    assert.equal(headings.length, 1, `${page} needs exactly one <h1>`);
    assert.ok(headings[0].endsWith("."), `${page}: the <h1> ends without a period`);
    const updated = html.match(/<p class="page-updated">LAST REVISED · ([A-Z]+) (\d{1,2}), (\d{4})<\/p>/);
    assert.ok(updated, `${page} has no "LAST REVISED · <MONTH> <D>, <YYYY>" line`);
    const [, month, day, year] = updated;
    assert.ok(MONTHS.includes(month), `${page}: ${month} is not a month`);
    const date = `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
    const entry = entries.find(({ loc }) => loc === `https://burrowsapps.com/${page}`);
    assert.ok(entry, `${page} is not in the sitemap`);
    assert.equal(entry.date, date, `${page}: the sitemap <lastmod> differs from the revision date`);
  }
});
