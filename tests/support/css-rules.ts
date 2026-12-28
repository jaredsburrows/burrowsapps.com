import assert from "node:assert/strict";

// A small reader for static/css/home.css, shared by the tests that check its rules.

export type Rule = { media: string | null; selectors: string[]; declarations: Map<string, string> };

// Every style rule with the at-rule it sits in, in source order. Enough CSS for
// home.css: at-rules nest one level deep and no string holds a brace.
export const rulesOf = (css: string): Rule[] => {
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

// The one rule for a selector in a media block (null: outside every block).
export const ruleFor = (rules: readonly Rule[], selector: string, media: string | null = null): Map<string, string> => {
  const found = rules.filter((rule) => rule.media === media && rule.selectors.includes(selector));
  assert.equal(found.length, 1, `expected one rule for ${selector} in ${media ?? "the top level"}`);
  return found[0].declarations;
};
