// The contact form's fields: room under an error, a focus ring, contrast, and
// sizes. These tests read the stylesheet; rendered gaps are checked in a browser.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ruleFor, rulesOf, type Rule } from "./support/css-rules.ts";

const REPO = new URL("../", import.meta.url);
const homeRules = async (): Promise<Rule[]> =>
  rulesOf(await readFile(new URL("static/css/home.css", REPO), "utf8"));

const FIELDS = [".field input", ".field textarea"];

type Color = { rgb: [number, number, number]; alpha: number };

// The color forms home.css uses for these fields: #rrggbb, rgba(), and a token.
const colorOf = (value: string, rules: readonly Rule[]): Color => {
  const token = value.match(/^var\((--[\w-]+)\)$/);
  if (token) {
    const declared = ruleFor(rules, ":root").get(token[1]);
    assert.ok(declared, `${token[1]} is not a token`);
    return colorOf(declared, rules);
  }
  const hex = value.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  if (hex) return { rgb: [parseInt(hex[1], 16), parseInt(hex[2], 16), parseInt(hex[3], 16)], alpha: 1 };
  const rgba = value.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  assert.ok(rgba, `cannot read the color ${value}`);
  return { rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], alpha: Number(rgba[4]) };
};

// A see-through color as it looks on an opaque one.
const over = (top: Color, bottom: Color): Color => ({
  rgb: [0, 1, 2].map((i) => top.rgb[i] * top.alpha + bottom.rgb[i] * (1 - top.alpha)) as Color["rgb"],
  alpha: 1,
});

// WCAG 2 contrast ratio of two opaque colors.
const luminance = ({ rgb }: Color): number => {
  const [red, green, blue] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
const contrast = (a: Color, b: Color): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

// The value a selector ends up with outside every media block: the last one set.
const declared = (rules: readonly Rule[], selector: string, property: string): string => {
  const value = rules
    .filter(({ media, selectors }) => media === null && selectors.includes(selector))
    .findLast(({ declarations }) => declarations.has(property))
    ?.declarations.get(property);
  assert.ok(value, `${selector} has no ${property}`);
  return value;
};

test("the contrast helper gives the known WCAG ratios", () => {
  const white = colorOf("#ffffff", []);
  assert.equal(contrast(white, colorOf("#000000", [])), 21);
  assert.equal(contrast(white, white), 1);
  assert.equal(contrast(white, colorOf("#767676", [])).toFixed(2), "4.54");
  assert.deepEqual(over(colorOf("rgba(0, 0, 0, 0.2)", []), white).rgb, [204, 204, 204]);
});

test("every field keeps 8px under its error line, whatever comes next in the form", async () => {
  const rules = await homeRules();
  assert.equal(ruleFor(rules, ".field").get("margin-bottom"), "8px");
  // Stacked fields: the row gap adds to the margin. No rule may take the margin away.
  assert.equal(ruleFor(rules, ".field-row").get("gap"), "10px 18px");
  for (const { selectors, declarations } of rules) {
    if (!selectors.some((selector) => /\.field$/.test(selector))) continue;
    for (const property of declarations.keys()) {
      if (/^margin/.test(property)) assert.equal(property, "margin-bottom", selectors.join(", "));
    }
  }
});

test("fields show the site's focus ring: 2px of accent, and no rule turns it off", async () => {
  const rules = await homeRules();
  assert.equal(ruleFor(rules, ":focus-visible").get("outline"), "2px solid var(--accent)");
  for (const { selectors, declarations } of rules) {
    if (!selectors.some((selector) => selector.startsWith(".field"))) continue;
    for (const property of declarations.keys()) assert.doesNotMatch(property, /^outline/, selectors.join(", "));
  }
});

test("the focus ring and the field borders reach 3:1 against the field and the card", async () => {
  const rules = await homeRules();
  const card = colorOf(declared(rules, ".form-card", "background"), rules);
  const ring = colorOf("var(--accent)", rules);
  for (const selector of FIELDS) {
    const field = colorOf(declared(rules, selector, "background"), rules);
    const border = declared(rules, selector, "border").match(/^1px solid (.+)$/);
    assert.ok(border, `${selector} has no 1px border`);
    // The field's own background is painted under its border.
    const line = over(colorOf(border[1], rules), field);
    for (const [name, surface] of [["field", field], ["card", card]] as const) {
      assert.ok(contrast(line, surface) >= 3, `${selector}: border on the ${name} is ${contrast(line, surface).toFixed(2)}:1`);
      assert.ok(contrast(ring, surface) >= 3, `the ring on the ${name} is ${contrast(ring, surface).toFixed(2)}:1`);
    }
  }
});

test("a placeholder is readable, and lighter than typed text and than the labels", async () => {
  const rules = await homeRules();
  const label = colorOf(declared(rules, ".field label", "color"), rules);
  for (const selector of FIELDS) {
    const field = colorOf(declared(rules, selector, "background"), rules);
    const typed = colorOf(declared(rules, selector, "color"), rules);
    const placeholder = over(colorOf(declared(rules, `${selector}::placeholder`, "color"), rules), field);
    assert.ok(contrast(placeholder, field) >= 4.5, `${selector}: ${contrast(placeholder, field).toFixed(2)}:1 on the field`);
    assert.ok(contrast(placeholder, typed) >= 3, `${selector}: ${contrast(placeholder, typed).toFixed(2)}:1 against typed text`);
    assert.ok(luminance(placeholder) > luminance(label), `${selector}: no lighter than the labels`);
    // Firefox fades placeholders unless told not to, which would undo the ratio above.
    assert.equal(declared(rules, `${selector}::placeholder`, "opacity"), "1");
  }
});

test("on touch screens the fields are 16px, so iOS does not zoom in on focus", async () => {
  const rules = await homeRules();
  const touch = "@media (pointer: coarse)";
  for (const selector of FIELDS) {
    assert.equal(ruleFor(rules, selector, touch).get("font-size"), "16px");
    // Same specificity: the later rule wins.
    const at = (media: string | null): number =>
      rules.findIndex((rule) => rule.media === media && rule.selectors.includes(selector));
    assert.ok(at(null) < at(touch), `${selector}: the base rule overrides the touch one`);
  }
});

test("the message box can be made taller, not wider", async () => {
  const resize = (await homeRules())
    .filter(({ declarations }) => declarations.has("resize"))
    .map(({ selectors, declarations }) => [selectors.join(", "), declarations.get("resize")]);
  assert.deepEqual(resize, [[".field textarea", "vertical"]]);
});
