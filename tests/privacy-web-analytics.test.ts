// The Privacy Policy's disclosure of Cloudflare Web Analytics. Cloudflare adds
// the beacon at the edge, so no file here loads it; the CSP is what shows that
// the site means it to run.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { policy } from "./support/csp.ts";
import { mainOf, textOf } from "./support/html-text.ts";

const read = async (path: string): Promise<string> => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const LABEL = "Website performance data.";

const item = async (): Promise<string> => {
  const section = /<h2>2\. [^<]*<\/h2>([\s\S]*?)<h2>/.exec(mainOf(await read("privacy.html")))?.[1] ?? "";
  const found = [...section.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, inner]) => inner).find((inner) => inner.startsWith(`<strong>${LABEL}</strong>`));
  assert.ok(found, `Section 2 has no "${LABEL}" item`);
  return found;
};

test("WA1: the item names the service, its provider, where the script comes from, and what it collects", async () => {
  const text = textOf(await item());
  for (const phrase of [
    "Cloudflare Web Analytics",
    "Cloudflare, Inc.",
    "static.cloudflareinsights.com",
    "pages viewed",
    "page-load performance timing",
    "referring pages",
    "browser type",
    "operating system",
    "device type",
    "country",
  ]) {
    assert.ok(text.includes(phrase), `the item does not say "${phrase}"`);
  }
});

test("WA2: what the service does not do is stated as Cloudflare's statement, not as ours", async () => {
  const denial = textOf(await item()).split(/(?<=\.)\s+(?=[A-Z])/).filter((sentence) => /cookies|local storage|fingerprint/.test(sentence));
  assert.equal(denial.length, 1, "expected one sentence on cookies, local storage, and fingerprinting");
  assert.match(denial[0], /^Cloudflare states that /);
  for (const word of ["cookies", "local storage", "fingerprint"]) assert.ok(denial[0].includes(word), `it does not mention ${word}`);
});

test("WA3: the item links Cloudflare's privacy policy, and privacy.md has the same item", async () => {
  const url = "https://www.cloudflare.com/privacypolicy/";
  assert.deepEqual([...((await item()).match(/<a\b[^>]*>/g) ?? [])], [`<a href="${url}" target="_blank" rel="noopener">`]);
  const line = (await read("privacy.md")).split("\n").find((candidate) => candidate.startsWith(`- **${LABEL}** `));
  assert.ok(line, "privacy.md has no such item");
  assert.ok(line.includes(`](${url})`), "privacy.md does not link the policy");
});

test("WA4: the CSP lets the disclosed script load from the host the policy names", async () => {
  const host = /delivered from ([a-z.]+[a-z])/.exec(textOf(await item()))?.[1];
  assert.ok(host, "the item does not say where the script is delivered from");
  assert.ok((policy().get("script-src") ?? []).some((source) => source === `https://${host}`));
});
