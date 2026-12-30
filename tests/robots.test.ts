import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { publishedFile } from "./support/static-site.ts";

// One group for every crawler. An empty Disallow allows everything (RFC 9309),
// and Agentmap names the ARD manifest.
const EXPECTED = `User-agent: *
Content-Signal: ai-train=yes, search=yes, ai-input=yes
Disallow:
Sitemap: https://burrowsapps.com/sitemap.xml
Agentmap: https://burrowsapps.com/.well-known/ard.json
`;

const readRobots = async (): Promise<string> => readFile(new URL("../robots.txt", import.meta.url), "utf8");

test("robots.txt is the one group that lets every crawler fetch everything, with the sitemap and the ARD manifest", async () => {
  assert.equal(await readRobots(), EXPECTED);
});

test("the files that robots.txt names are published", async () => {
  const urls = [...(await readRobots()).matchAll(/^(?:Sitemap|Agentmap): (\S+)$/gm)].map(([, url]) => new URL(url));
  assert.equal(urls.length, 2);
  for (const url of urls) {
    assert.equal(url.origin, "https://burrowsapps.com");
    assert.notEqual(publishedFile(url.pathname), null, url.pathname);
  }
});

test("auth.md and the README state the content signals that robots.txt grants", async () => {
  const signals = (text: string): string[] => (text.match(/\b(?:search|ai-input|ai-train)=(?:yes|no)\b/g) ?? []).sort();
  const granted = signals(await readRobots());
  assert.equal(granted.length, 3);
  assert.deepEqual(signals(await readFile(new URL("../auth.md", import.meta.url), "utf8")), granted);
  const policy = (await readFile(new URL("../README.md", import.meta.url), "utf8")).split("\n").find((line) => line.startsWith("The policy lives only in `robots.txt`"));
  for (const signal of granted) assert.ok(policy?.includes(signal), signal);
});
