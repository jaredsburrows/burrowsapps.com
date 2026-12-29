// The contact section's left column: the address, then the LinkedIn link.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

const ADDRESS = "contact@burrowsapps.com";

const contactSection = async (): Promise<string> => {
  const match = (await read("index.html")).match(/<section id="contact"[^>]*>([\s\S]*?)<\/section>/);
  assert.ok(match, "index.html has no contact section");
  return match[1];
};

// The declarations of the one rule with exactly this selector in home.css.
const ruleBody = async (selector: string): Promise<string> => {
  const css = (await read("static/css/home.css")).replace(/\/\*[\s\S]*?\*\//g, "");
  const bodies = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, prelude]) => prelude.trim() === selector)
    .map(([, , body]) => body.replace(/\s+/g, " ").trim());
  assert.equal(bodies.length, 1, `expected one rule for ${selector}`);
  return bodies[0];
};

// The form's <noscript> note repeats the address; tests/contact-worker.test.ts covers it.
test("the contact section has one mailto link, and its text is the address itself", async () => {
  const links = [...(await contactSection()).replace(/<noscript>[\s\S]*?<\/noscript>/, "").matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)]
    .map(([, attributes, text]) => ({ attributes: attributes.trim(), text }))
    .filter(({ attributes }) => /mailto:/i.test(attributes));
  assert.deepEqual(links, [{ attributes: `class="contact-alt" href="mailto:${ADDRESS}"`, text: ADDRESS }]);
});

test("the address comes after the blurb and before the LinkedIn link", async () => {
  const section = await contactSection();
  const blurb = section.indexOf('class="contact-blurb"');
  const email = section.indexOf(`href="mailto:${ADDRESS}"`);
  const linkedIn = section.indexOf('href="https://linkedin.com/company/burrows-applications"');
  assert.ok(blurb >= 0 && email >= 0 && linkedIn >= 0, "the blurb, the address, or the LinkedIn link is missing");
  assert.ok(blurb < email && email < linkedIn);
});

test("the section shows no other address than that one and the form's example", async () => {
  const addresses = (await contactSection()).match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];
  assert.deepEqual([...new Set(addresses)].sort(), [ADDRESS, "you@company.com"]);
});

test("each contact link has its own line and is 44px tall", async () => {
  const body = await ruleBody(".contact-alt");
  assert.match(body, /(?:^|; )display: block;/);
  const pixels = (property: string): number => {
    const match = body.match(new RegExp(`(?:^|; )${property}: (\\d+)px;`));
    assert.ok(match, `.contact-alt has no ${property}`);
    return Number(match[1]);
  };
  assert.equal(pixels("line-height") + 2 * pixels("padding-block"), 44);
  assert.equal(await ruleBody(".contact-alt + .contact-alt"), "margin-top: 0;");
});
