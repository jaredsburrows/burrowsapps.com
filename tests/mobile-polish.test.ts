// The footer and the bar on small screens. These tests read the stylesheet; the
// rendered sizes are checked in a browser.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ruleFor, rulesOf, type Rule } from "./support/css-rules.ts";
import { HTML_PAGES } from "./support/pages.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

const homeRules = async (): Promise<Rule[]> => rulesOf(await read("static/css/home.css"));

// F: footer targets.

test("F1: every footer link is a 44px tall box with its text centered", async () => {
  const link = ruleFor(await homeRules(), ".footer a");
  assert.equal(link.get("display"), "inline-flex", "min-height does nothing on an inline link");
  assert.equal(link.get("align-items"), "center");
  assert.equal(link.get("min-height"), "44px");
});

test("F2: wrapped footer rows add no gap, and no negative margin makes targets overlap", async () => {
  const rules = await homeRules();
  for (const selector of [".footer-row", ".footer-group"]) {
    assert.equal(ruleFor(rules, selector).get("gap"), "0 22px", `${selector} has the wrong gap`);
  }
  for (const property of ruleFor(rules, ".footer a").keys()) {
    assert.doesNotMatch(property, /^margin/, "a footer link has a margin");
  }
});

test("F3: the footer's own padding makes room for the taller links", async () => {
  assert.equal(ruleFor(await homeRules(), ".footer").get("padding"), "10px clamp(20px, 4.5vw, 56px)");
});

test("F4: no media block changes the size of a footer link", async () => {
  const overrides = (await homeRules()).filter(
    ({ media, selectors }) => media !== null && selectors.some((selector) => /^\.footer.* a\b/.test(selector)),
  );
  for (const { declarations } of overrides) {
    assert.deepEqual([...declarations.keys()], ["transition"]);
  }
});

// N: the bar on phones.

const PHONES = "@media (max-width: 599px)";
const SMALL_PHONES = "@media (max-width: 360px)";

test("N1: the section links are never hidden", async () => {
  const rules = await homeRules();
  assert.ok(rules.some(({ selectors }) => selectors.includes(".nav-links .text-link")), "no .text-link rule");
  for (const { media, selectors, declarations } of rules) {
    if (declarations.get("display") !== "none") continue;
    for (const selector of selectors) {
      assert.doesNotMatch(selector, /\.(nav-section|text-link)$/, `${selector} is hidden in ${media ?? "the top level"}`);
    }
  }
});

test("N2: LinkedIn is the one thing the bar hides, and only on phones", async () => {
  const hidden = (await homeRules())
    .filter(({ declarations }) => declarations.get("display") === "none")
    .flatMap(({ media, selectors }) => selectors.map((selector) => ({ media, selector })))
    .filter(({ selector }) => /\.(nav|brand|text-link|pill)/.test(selector));
  assert.deepEqual(hidden, [{ media: PHONES, selector: ".nav-links .text-link:not(.nav-section)" }]);
});

test("N3: on phones the links take a full second row, with the pill at its right edge", async () => {
  const rules = await homeRules();
  assert.equal(ruleFor(rules, ".nav-row", PHONES).get("flex-wrap"), "wrap");
  assert.equal(ruleFor(rules, ".nav-links", PHONES).get("flex"), "0 0 100%");
  assert.equal(ruleFor(rules, ".nav-links", PHONES).get("flex-wrap"), "wrap");
  assert.equal(ruleFor(rules, ".nav-links .pill", PHONES).get("margin-left"), "auto");
});

test("N4: on phones the pill's hit area reaches past its visible edge", async () => {
  const rules = await homeRules();
  assert.equal(ruleFor(rules, ".nav-links .pill", PHONES).get("position"), "relative");
  const area = ruleFor(rules, ".nav-links .pill::after", PHONES);
  assert.equal(area.get("content"), "''", "a pseudo-element with no content is not drawn");
  assert.equal(area.get("position"), "absolute");
  assert.equal(area.get("inset"), "-7px 0");
});

test("N5: the smallest phones override the phone padding, so their block comes later", async () => {
  const rules = await homeRules();
  assert.equal(ruleFor(rules, ".nav", PHONES).get("padding-block"), "16px");
  assert.equal(ruleFor(rules, ".nav", SMALL_PHONES).get("padding"), "16px");
  const first = (media: string): number => rules.findIndex((rule) => rule.media === media);
  assert.ok(first(PHONES) < first(SMALL_PHONES));
});

for (const page of HTML_PAGES) {
  test(`N6: the bar of ${page} links Services, Technologies, and the contact section, in that order`, async () => {
    const bar = (await read(page)).match(/<nav class="nav"[^>]*>([\s\S]*?)<\/nav>/);
    assert.ok(bar, `${page} has no bar`);
    const links = [...bar[1].matchAll(/<a class="([^"]*)" href="([^"]*)"[^>]*>([^<]*)<\/a>/g)]
      .map(([, classes, href, text]) => ({ classes, href, text }))
      .filter(({ href }) => href.includes("#"));
    const home = page === "index.html" ? "" : "/";
    assert.deepEqual(links, [
      { classes: "text-link nav-section", href: `${home}#services`, text: "Services" },
      { classes: "text-link nav-section", href: `${home}#technologies`, text: "Technologies" },
      { classes: "pill", href: `${home}#contact`, text: "Get in touch" },
    ]);
  });
}
