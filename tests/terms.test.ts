// What the Terms of Use say, and that it stays true of the site. The text is a
// legal draft the owner signed off on; these tests pin its structure, the
// clauses that were asked for, the definitions it shares with the privacy
// policy, and every statement it makes about how the site behaves.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { openapi } from "../workers/agent-readiness/api.ts";
import { mainOf, textOf } from "./support/html-text.ts";
import { LEGAL_PAGES } from "./support/pages.ts";
import { resolveSiteUrl } from "./support/site-map.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

const HEADINGS = [
  "1. Acceptance of these Terms",
  "2. What the Services are and are not",
  "3. Content and accuracy",
  "4. Contact form",
  "5. Public API and agent interfaces",
  "6. Intellectual property",
  "7. Third-party links and platforms",
  "8. Disclaimer of warranties",
  "9. Limitation of liability",
  "10. Governing law",
  "11. Changes to these Terms",
  "12. Contact",
];

const hrefsOf = (html: string): string[] => [...html.matchAll(/<a\b[^>]*\shref="([^"]+)"/gi)].map(([, href]) => href);

const headingsOf = (html: string): string[] => [...html.matchAll(/<h2>([\s\S]*?)<\/h2>/g)].map(([, inner]) => textOf(inner));

// The HTML of each numbered section of <main>, keyed by its number.
const sections = async (): Promise<Map<number, string>> => {
  const parts = mainOf(await read("terms.html")).split(/<h2>/).slice(1);
  return new Map(parts.map((part) => [Number.parseInt(part, 10), part]));
};

const section = async (number: number): Promise<{ html: string; text: string }> => {
  const html = (await sections()).get(number);
  assert.ok(html, `terms.html has no section ${number}`);
  return { html, text: textOf(html) };
};

const count = (text: string, part: string): number => text.split(part).length - 1;

test("L1: the page has the Terms title, canonical URL, heading, and a description", async () => {
  const html = await read("terms.html");
  assert.equal(textOf((html.match(/<title>([\s\S]*?)<\/title>/) ?? ["", ""])[1]), "Terms of Use | Burrows Applications");
  assert.match(html, /<link rel="canonical" href="https:\/\/burrowsapps\.com\/terms\.html">/);
  assert.deepEqual([...html.matchAll(/<h1>([\s\S]*?)<\/h1>/g)].map(([, inner]) => textOf(inner)), ["Terms of Use."]);
  const description = html.match(/<meta name="description"\s+content="([^"]*)">/);
  assert.ok(description && description[1].trim() !== "", "the meta description is empty");
});

test("L2: the twelve section headings are the agreed ones, numbered 1 to 12 in order", async () => {
  const headings = headingsOf(mainOf(await read("terms.html")));
  assert.deepEqual(headings, HEADINGS);
  for (const [index, heading] of headings.entries()) assert.ok(heading.startsWith(`${index + 1}. `), heading);
});

test("L3: the Terms define Site, Products, and Services in the privacy policy's words", async () => {
  const start = "(a) the website located at";
  const end = 'the "Services").';
  const definition = (text: string, page: string): string => {
    assert.equal(count(text, start), 1, `${page} must define the Site exactly once`);
    const from = text.indexOf(start);
    const to = text.indexOf(end, from);
    assert.ok(to > from, `${page} does not end the definitions with ${end}`);
    return text.slice(from, to + end.length);
  };
  const terms = definition(textOf(mainOf(await read("terms.html"))), "terms.html");
  const privacy = definition(textOf(mainOf(await read("privacy.html"))), "privacy.html");
  assert.equal(terms, privacy);
});

test("L4: each clause that was asked for is in its own section", async () => {
  assert.ok(hrefsOf((await section(1)).html).includes("https://burrowsapps.com/privacy.html"), "1 links the privacy policy");

  const contact = (await section(4)).text;
  for (const phrase of ["contact form", "unsolicited", "rate limits"]) assert.ok(contact.includes(phrase), `4 lacks "${phrase}"`);

  const agents = await section(5);
  for (const phrase of ["read-only", "rate limited", "Sections 8 and 9"]) assert.ok(agents.text.includes(phrase), `5 lacks "${phrase}"`);
  assert.ok(hrefsOf(agents.html).includes("https://burrowsapps.com/developers.md"), "5 links developers.md");

  const platforms = (await section(7)).text;
  for (const name of ["Google Play", "LinkedIn", "X / Twitter"]) assert.ok(platforms.includes(name), `7 does not name ${name}`);

  const warranties = (await section(8)).text;
  for (const phrase of ['"as is"', '"as available,"']) assert.ok(warranties.includes(phrase), `8 lacks ${phrase}`);

  assert.ok((await section(9)).text.includes("in no event"), "9 lacks the exclusion of damages");
  assert.ok((await section(10)).text.includes("State of Florida, United States of America"), "10 lacks the governing law");
  assert.ok(hrefsOf((await section(11)).html).includes("https://burrowsapps.com/terms.html"), "11 links the Terms");
  assert.ok(hrefsOf((await section(12)).html).includes("mailto:contact@burrowsapps.com"), "12 links the contact address");
});

test("L5: every section a legal page refers to exists on that page", async () => {
  for (const page of LEGAL_PAGES) {
    const main = mainOf(await read(page));
    const numbers = new Set(headingsOf(main).map((heading) => Number.parseInt(heading, 10)));
    for (const [reference, first, second] of textOf(main).matchAll(/\bSections? (\d+)(?: and (\d+))?/g)) {
      for (const number of [first, second].filter(Boolean)) {
        assert.ok(numbers.has(Number(number)), `${page}: "${reference}" names no section`);
      }
    }
  }
});

test("L6: the Terms link and name no site but this one", async () => {
  const html = await read("terms.html");
  for (const href of hrefsOf(mainOf(html))) {
    if (href === "mailto:contact@burrowsapps.com") continue;
    assert.ok(href.startsWith("https://burrowsapps.com/"), `terms.html links ${href} in <main>`);
    assert.ok(resolveSiteUrl(href), `${href} does not resolve`);
  }
  const markdown = await read("terms.md");
  for (const [url] of markdown.matchAll(/https:\/\/[^\s)]+/g)) {
    assert.ok(url.startsWith("https://burrowsapps.com/"), `terms.md links ${url}`);
    assert.ok(resolveSiteUrl(url), `${url} does not resolve`);
  }
  const hosts = new Set([...markdown.matchAll(/\b[a-z0-9-]+\.(?:com|net|org|io|app|dev|co)\b/gi)].map(([host]) => host.toLowerCase()));
  assert.deepEqual([...hosts], ["burrowsapps.com"]);
  for (const href of hrefsOf(html).filter((target) => target.startsWith("https://"))) {
    assert.ok(["burrowsapps.com", "linkedin.com", "x.com"].includes(new URL(href).hostname), `terms.html links ${href}`);
  }
});

test("L7: the Terms use American spelling", async () => {
  const markdown = (await read("terms.md")).toLowerCase();
  for (const british of ["modernis", "organis", "optimis", "specialis", "behaviour", "colour", "centre", "licence", "favour", "honour", "judgement"]) {
    assert.ok(!markdown.includes(british), `terms.md uses "${british}"`);
  }
});

test("L8: what the Terms say about the site is true of it", async () => {
  // Section 4: the form has abuse checks and a rate limit, and the only
  // automated sender the Terms allow is the tool the homepage registers.
  const contactWorker = await read("workers/contact/index.js");
  assert.ok(contactWorker.includes("env.TURNSTILE_SECRET"), "the contact Worker no longer checks Turnstile");
  assert.ok(contactWorker.includes("env.RATE_LIMITER"), "the contact Worker no longer rate limits");
  assert.ok((await read("static/js/home.js")).includes("registerTool("), "the homepage no longer registers its tool");

  // Section 5: the API is read-only and rate limited.
  const paths = openapi().paths as Record<string, Record<string, unknown>>;
  for (const [path, operations] of Object.entries(paths)) assert.deepEqual(Object.keys(operations), ["get"], path);
  assert.match(await read("wrangler.jsonc"), /"name": "PUBLIC_LIMITER"/);

  // Section 6: automated use is governed by the content signals in robots.txt.
  assert.match(await read("robots.txt"), /^Content-Signal: /m);
});

test("L9: the Terms set no dollar cap on liability and no exclusive venue", async () => {
  const liability = (await section(9)).text;
  for (const phrase of ["$", "dollar", "total liability"]) assert.ok(!liability.includes(phrase), `9 has "${phrase}"`);
  const law = (await section(10)).text;
  for (const phrase of ["venue", "exclusively", "courts"]) assert.ok(!law.includes(phrase), `10 has "${phrase}"`);
});
