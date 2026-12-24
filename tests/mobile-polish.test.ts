// The footer and the bar on small screens. These tests read the stylesheet; the
// rendered sizes are checked in a browser.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

type Rule = { media: string | null; selectors: string[]; declarations: Map<string, string> };

// Every style rule with the at-rule it sits in, in source order. Enough CSS for
// home.css: at-rules nest one level deep and no string holds a brace.
const rulesOf = (css: string): Rule[] => {
  const rules: Rule[] = [];
  let media: string | null = null;
  for (const [, prelude, body, end] of css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/([^{}]+)\{(?:([^{}]*)\})?|(\})/g)) {
    if (end) {
      media = null;
    } else if (body === undefined) {
      media = prelude.trim();
    } else {
      const declarations = body
        .split(";")
        .filter((line) => line.trim() !== "")
        .map((line): [string, string] => {
          const colon = line.indexOf(":");
          return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
        });
      rules.push({
        media,
        selectors: prelude.split(",").map((selector) => selector.trim()),
        declarations: new Map(declarations),
      });
    }
  }
  return rules;
};

const homeRules = async (): Promise<Rule[]> => rulesOf(await read("static/css/home.css"));

// The one rule for a selector in a media block (null: outside every block).
const ruleFor = (rules: readonly Rule[], selector: string, media: string | null = null): Map<string, string> => {
  const found = rules.filter((rule) => rule.media === media && rule.selectors.includes(selector));
  assert.equal(found.length, 1, `expected one rule for ${selector} in ${media ?? "the top level"}`);
  return found[0].declarations;
};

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
    ({ media, selectors }) => media !== null && selectors.some((selector) => selector.startsWith(".footer")),
  );
  for (const { declarations } of overrides) {
    assert.deepEqual([...declarations.keys()], ["transition"]);
  }
});
