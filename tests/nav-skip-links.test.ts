// The skip link and the bar: every page can skip its bar, the skip link does
// not cover the brand, and the bar's links are the same on every page and tall
// enough to hit. Rendered boxes are checked in a browser.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ruleFor, rulesOf, type Rule } from "./support/css-rules.ts";
import { HTML_PAGES } from "./support/pages.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");
const homeRules = async (): Promise<Rule[]> => rulesOf(await read("static/css/home.css"));

const PHONES = "@media (max-width: 599px)";

const barOf = (html: string, page: string): string => {
  const match = html.match(/<nav class="nav"[^>]*>[\s\S]*?<\/nav>/);
  assert.ok(match, `${page} has no bar`);
  return match[0];
};

// S: skip links.

for (const page of HTML_PAGES) {
  test(`S1: ${page} starts with one skip link, to a target after its bar`, async () => {
    const html = await read(page);
    const links = [...html.matchAll(/<a class="skip-link" href="#([\w-]+)">([^<]+)<\/a>/g)];
    assert.equal(links.length, 1, "expected one skip link");
    const [link] = links;
    const [, id, text] = link;
    const isHome = page === "index.html";
    assert.equal(text, isHome ? "Skip to contact" : "Skip to content");
    assert.equal(html.indexOf("<a "), link.index, "another link comes first");
    const targets = [...html.matchAll(new RegExp(`<(\\w+)\\b[^>]* id="${id}"`, "g"))];
    assert.equal(targets.length, 1, `#${id} is not one element`);
    assert.equal(targets[0][1], isHome ? "section" : "main");
    assert.ok(targets[0].index > html.indexOf("</nav>"), `#${id} does not skip the bar`);
  });
}

test("S2: a focused skip link takes its own row above the bar, so it covers nothing", async () => {
  const rules = await homeRules();
  const hidden = ruleFor(rules, ".skip-link");
  assert.equal(hidden.get("position"), "absolute", "the unfocused link takes up space");
  assert.equal(hidden.get("left"), "-9999px");
  const focused = ruleFor(rules, ".skip-link:focus");
  assert.equal(focused.get("position"), "static");
  assert.equal(focused.get("display"), "block", "an inline link's padding does not push the bar down");
  assert.equal(focused.get("width"), "fit-content");
});

test("S3: a jump from the skip link allows for the row that goes away with it", async () => {
  // 8px margin, 10px padding twice, and a 17px line. Without it Firefox stops that much too low.
  const rules = await homeRules();
  assert.equal(ruleFor(rules, "html:has(.skip-link:focus)").get("scroll-padding-top"), "45px");
  assert.equal(ruleFor(rules, ".skip-link:focus").get("margin"), "8px 8px 0");
  assert.equal(ruleFor(rules, ".skip-link").get("padding"), "10px 18px");
});

// B: the bar.

test("B1: every page's bar has the same links", async () => {
  const linksOf = (html: string, page: string): string[] =>
    [...barOf(html, page).matchAll(/<a\b[^>]*>[^<]*<\/a>/g)].map(([link]) =>
      link.replace(/\s+/g, " ").replace('href="/#', 'href="#'),
    );
  const home = linksOf(await read("index.html"), "index.html");
  assert.equal(home.length, 5);
  assert.equal(home.filter((link) => link.endsWith(">LinkedIn</a>")).length, 1);
  for (const page of HTML_PAGES) assert.deepEqual(linksOf(await read(page), page), home, page);
});

// The room padding adds to a link is taken back by an equal negative margin.
const assertSameBarHeight = (rule: Map<string, string>, padding: string): void => {
  assert.equal(rule.get("padding-block"), padding);
  assert.equal(rule.get("margin-block"), padding.replace(/\d+px/g, "-$&"));
};

test("B2: the brand and every text link have a 44px hit area that leaves the bar's height alone", async () => {
  const rules = await homeRules();
  // Around lines of 20px and 16px.
  assertSameBarHeight(ruleFor(rules, ".brand"), "12px");
  assertSameBarHeight(ruleFor(rules, ".nav-links .text-link"), "14px");
});

test("B3: on phones the brand's hit area stops short of the second row and of the screen's edge", async () => {
  const rules = await homeRules();
  assertSameBarHeight(ruleFor(rules, ".brand", PHONES), "11px 5px");
  const base = rules.findIndex(({ media, selectors }) => media === null && selectors.includes(".brand"));
  assert.ok(base < rules.findIndex(({ media }) => media === PHONES), "the base rule overrides the phone one");
});
