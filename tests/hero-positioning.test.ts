// The hero: the heading says what is built and for whom, and the tagline stays
// above it as the brand line. The social preview repeats both.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { COMPANY } from "../workers/agent-readiness/facts.ts";
import { ruleFor, rulesOf } from "./support/css-rules.ts";
import { textOf } from "./support/html-text.ts";
import { LEGAL_PAGES, SERVICE_PAGES } from "./support/pages.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

const HEADING = "Android, iOS, and web apps for growing businesses.";

test("HP1: the hero is the tagline as a paragraph, then the heading", async () => {
  const hero = (await read("index.html")).match(/<div class="hero">([\s\S]*?)<p class="lede">/);
  assert.ok(hero, "no hero");
  const blocks = [...hero[1].matchAll(/<(p|h1)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map(([, tag, attributes, inner]) => ({
    tag,
    attributes: attributes.trim(),
    text: textOf(inner),
  }));
  assert.deepEqual(blocks, [
    { tag: "p", attributes: 'class="eyebrow"', text: COMPANY.tagline },
    { tag: "h1", attributes: "", text: HEADING },
  ]);
});

test("HP2: index.md opens with the tagline and the heading", async () => {
  const lines = (await read("index.md")).split("\n").filter((line) => line !== "");
  assert.deepEqual(lines.slice(0, 3), ["# Burrows Applications", COMPANY.tagline, `**${HEADING}**`]);
});

test("HP3: the tagline paragraph has no margin of its own to push the heading down", async () => {
  assert.equal(ruleFor(rulesOf(await read("static/css/home.css")), ".hero .eyebrow").get("margin"), "0");
});

for (const page of ["index.html", ...LEGAL_PAGES, ...SERVICE_PAGES]) {
  test(`HP4: the social image's alt text on ${page} quotes the heading and the tagline`, async () => {
    const alts = [...(await read(page)).matchAll(/<meta\s+(?:property|name)="(?:og|twitter):image:alt"\s+content="([^"]*)">/g)];
    assert.equal(alts.length, 2);
    for (const [, alt] of alts) {
      assert.ok(alt.includes(`'${HEADING}'`), alt);
      assert.ok(alt.includes(`'${COMPANY.tagline}'`), alt);
    }
  });
}

// Reads the frame header of a JPEG, the segment that holds its pixel size.
const jpegSize = (bytes: Buffer): { width: number; height: number } => {
  assert.equal(bytes.readUInt16BE(0), 0xffd8, "not a JPEG");
  let at = 2;
  while (at < bytes.length) {
    const marker = bytes.readUInt16BE(at);
    if (marker >= 0xffc0 && marker <= 0xffc2) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return assert.fail("no frame header");
};

test("HP5: the social image is the size its tags say", async () => {
  const html = await read("index.html");
  const size = (side: string): number => Number(html.match(new RegExp(`og:image:${side}" content="(\\d+)"`))?.[1]);
  assert.deepEqual(jpegSize(await readFile(new URL("static/img/og.jpg", REPO))), { width: size("width"), height: size("height") });
});
