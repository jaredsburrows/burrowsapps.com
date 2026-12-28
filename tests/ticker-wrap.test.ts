// The hero's specialties line on phones: too long for one row there, so it
// stacks, and the dots that separate the items go away with the row.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ruleFor, rulesOf, type Rule } from "./support/css-rules.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");
const homeRules = async (): Promise<Rule[]> => rulesOf(await read("static/css/home.css"));

const PHONES = "@media (max-width: 480px)";

test("on phones each specialty has its own line and no dot is left hanging", async () => {
  const rules = await homeRules();
  const ticker = ruleFor(rules, ".ticker", PHONES);
  assert.equal(ticker.get("flex-direction"), "column");
  assert.equal(ticker.get("align-items"), "flex-start", "a column would center the items");
  assert.equal(ruleFor(rules, ".ticker .dot", PHONES).get("display"), "none");
});

test("the phone rules come after the ones they override", async () => {
  const rules = await homeRules();
  for (const selector of [".ticker", ".ticker .dot"]) {
    const at = (media: string | null): number =>
      rules.findIndex((rule) => rule.media === media && rule.selectors.includes(selector));
    assert.ok(at(null) >= 0 && at(null) < at(PHONES), selector);
  }
});

test("wider screens keep the row and its dots", async () => {
  const rules = await homeRules();
  assert.equal(ruleFor(rules, ".ticker").get("flex-direction"), undefined);
  const hidden = rules.filter(
    ({ selectors, declarations }) => selectors.includes(".ticker .dot") && declarations.get("display") === "none",
  );
  assert.deepEqual(hidden.map(({ media }) => media), [PHONES]);
});

test("every dot is hidden from screen readers and sits between two items", async () => {
  const ticker = (await read("index.html")).match(/<div class="ticker"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(ticker, "no ticker");
  const kinds = [...ticker[1].matchAll(/<span([^>]*)>/g)].map(([, attributes]) => attributes.trim());
  const dot = 'class="dot" aria-hidden="true"';
  assert.ok(kinds.length % 2 === 1, "a dot has no item after it");
  kinds.forEach((attributes, index) => assert.equal(attributes, index % 2 === 1 ? dot : ""));
});
