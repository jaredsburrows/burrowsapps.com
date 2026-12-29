// Google Tag Manager is gone: its container had no tags, so it only loaded a
// second copy of Google's code. Google Analytics stays, through gtag.js.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { policy } from "./support/csp.ts";
import { mainOf, textOf } from "./support/html-text.ts";
import { HTML_PAGES } from "./support/pages.ts";

const read = async (path: string): Promise<string> => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const TAG_MANAGER = [/\bGTM-[A-Z0-9]+/, /\bgtm\.(?:js|start)\b/, /\bns\.html\b/, /Tag\s+Manager/i];

for (const page of HTML_PAGES) {
  test(`RG1: ${page} loads gtag.js once, configures Analytics once, and has no Tag Manager`, async () => {
    const html = await read(page);
    for (const trace of TAG_MANAGER) assert.doesNotMatch(html, trace);
    assert.equal(html.match(/<script async src="https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-D66SZ7FMWX"><\/script>/g)?.length, 1);
    assert.equal(html.match(/gtag\('config', 'G-D66SZ7FMWX'/g)?.length, 1);
  });
}

test("RG2: the policy allows no inline style and frames only Turnstile", () => {
  assert.deepEqual(policy().get("style-src"), ["'self'"]);
  assert.deepEqual(policy().get("frame-src"), ["https://challenges.cloudflare.com"]);
});

test("RG3: script-src has one hash, for the gtag.js setup, and still allows gtag.js", () => {
  const sources = policy().get("script-src") ?? [];
  assert.equal(sources.filter((source) => source.startsWith("'sha256-")).length, 1);
  assert.ok(sources.some((source) => source === "https://www.googletagmanager.com"));
});

test("RG4: the Privacy Policy names Google Analytics and not Tag Manager", async () => {
  for (const [name, text] of [["privacy.html", textOf(mainOf(await read("privacy.html")))], ["privacy.md", await read("privacy.md")]]) {
    assert.ok(text.includes("The Site uses Google Analytics to collect usage information"), name);
    assert.doesNotMatch(text, /Tag Manager/i, name);
  }
});

test("RG5: the Privacy Policy's revision date is the sitemap's lastmod for the page", async () => {
  const revised = /LAST REVISED · ([A-Z]+ \d{1,2}, \d{4})/.exec(await read("privacy.html"))?.[1];
  assert.ok(revised, "privacy.html has no revision date");
  const lastmod = /privacy\.html<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/.exec(await read("sitemap.xml"))?.[1];
  assert.ok(lastmod, "sitemap.xml has no lastmod for privacy.html");
  assert.equal(Date.parse(lastmod), Date.parse(`${revised} UTC`));
  assert.ok(Date.parse(lastmod) >= Date.UTC(2026, 11, 28), `${lastmod} is earlier than the day Tag Manager was removed`);
});
