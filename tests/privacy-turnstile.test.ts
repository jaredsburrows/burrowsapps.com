// The Privacy Policy's disclosure of the contact form's Turnstile check: it is
// there, it links to Cloudflare's policies, and it matches what the site does.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mainOf, textOf } from "./support/html-text.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

// The inner HTML of each list item of Section 2: the part of <main> between
// its <h2> and the next one.
const siteItems = async (): Promise<string[]> => {
  const section = mainOf(await read("privacy.html")).match(/<h2>2\. [^<]*<\/h2>([\s\S]*?)<h2>/);
  assert.ok(section, "privacy.html has no Section 2");
  return [...section[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, inner]) => inner);
};

const turnstileItem = async (): Promise<string> => {
  const item = (await siteItems()).find((inner) => inner.startsWith("<strong>Spam and abuse prevention.</strong>"));
  assert.ok(item, "Section 2 has no item on abuse prevention");
  return item;
};

test("V1: Section 2 covers analytics, performance data, the contact form, and abuse prevention, in that order", async () => {
  const labels = (await siteItems()).map((item) => textOf(item.match(/^<strong>([\s\S]*?)<\/strong>/)?.[1] ?? ""));
  assert.deepEqual(labels, ["Analytics data.", "Website performance data.", "Contact form submissions.", "Spam and abuse prevention."]);
});

test("V2: the item names the service, its provider, and the signals it collects", async () => {
  const text = textOf(await turnstileItem());
  for (const phrase of [
    "Cloudflare Turnstile",
    "Cloudflare, Inc.",
    "IP address",
    "TLS fingerprint",
    "user-agent header",
    "whether or not you submit one",
  ]) {
    assert.ok(text.includes(phrase), `the item does not say "${phrase}"`);
  }
  // Cloudflare does not say whether Turnstile sets cookies, so neither does the
  // policy, and the item stands alone rather than pointing at another section.
  for (const word of ["cookie", "Section"]) assert.ok(!text.includes(word), `the item says "${word}"`);
});

test("V3: the item links Cloudflare's privacy policy, then the Turnstile addendum", async () => {
  const urls = ["https://www.cloudflare.com/privacypolicy/", "https://www.cloudflare.com/turnstile-privacy-policy/"];
  const links = (await turnstileItem()).match(/<a\b[^>]*>/g) ?? [];
  assert.deepEqual([...links], urls.map((url) => `<a href="${url}" target="_blank" rel="noopener">`));
  const markdown = await read("privacy.md");
  for (const url of urls) assert.ok(markdown.includes(`](${url})`), `privacy.md does not link ${url}`);
});

test("V4: the site loads Turnstile, and the contact Worker checks the token with the visitor's IP address", async () => {
  const api = "https://challenges.cloudflare.com/turnstile/v0/api.js";
  const sources = [await read("index.html"), await read("static/js/home.js")];
  assert.ok(sources.some((source) => source.includes(api)), `neither index.html nor home.js names ${api}`);
  const worker = await read("workers/contact/index.js");
  for (const code of ['body.append("response", token)', 'body.append("remoteip", ip)', "env.TURNSTILE_SECRET"]) {
    assert.ok(worker.includes(code), `the contact Worker no longer has ${code}`);
  }
});

test("V5: the policy's revision date is not earlier than the day Turnstile was disclosed", async () => {
  const updated = (await read("privacy.html")).match(
    /<p class="page-updated">LAST REVISED · ([A-Z]+ \d{1,2}, \d{4})<\/p>/,
  );
  assert.ok(updated, "privacy.html has no revision date");
  const revised = Date.parse(`${updated[1]} UTC`);
  assert.ok(!Number.isNaN(revised), `${updated[1]} is not a date`);
  assert.ok(revised >= Date.UTC(2026, 11, 24), `${updated[1]} is earlier than December 24, 2026`);
});
