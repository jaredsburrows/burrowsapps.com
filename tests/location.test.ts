// Where the company is and whom it works for: one sentence, the same on the
// page, in its markdown copy, and in every interface that serves the facts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ANSWERS } from "../workers/agent-readiness/a2a.ts";
import { openapi } from "../workers/agent-readiness/api.ts";
import { COMPANY } from "../workers/agent-readiness/facts.ts";
import { textOf } from "./support/html-text.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

const LOCATION = "Based in the United States, working remotely with clients across the US.";

// The founder's own site: a link for readers, not part of the structured data (L5).
const FOUNDER_SITE = "https://jaredsburrows.com/";

test("L1: the facts state the location and the service area", () => {
  assert.equal(COMPANY.location, LOCATION);
  assert.equal(COMPANY.areaServed, "United States");
});

test("L2: the contact section says it once, after the founder, between the blurb and the address", async () => {
  const section = (await read("index.html")).match(/<section id="contact"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? "";
  const lines = [...section.matchAll(/<(p|a) class="(contact-[a-z]+)"[^>]*>([\s\S]*?)<\/\1>/g)];
  assert.deepEqual(lines.map(([, , name]) => name), ["contact-blurb", "contact-location", "contact-alt", "contact-alt"]);
  assert.equal(textOf(lines[1][3]), `Founded by ${COMPANY.founder}. ${LOCATION}`);
});

test("L3: index.md and the agent skill have the sentence", async () => {
  for (const path of ["index.md", ".well-known/agent-skills/contact-burrows-applications/SKILL.md"]) {
    assert.equal((await read(path)).split(LOCATION).length, 2, path);
  }
});

test("L4: the A2A profile says it, and the OpenAPI Company schema requires every company fact", () => {
  const { text, data } = ANSWERS["company-profile"]();
  assert.ok(text.includes(LOCATION));
  assert.equal(data.location, LOCATION);
  const { schemas } = openapi().components as { schemas: Record<string, { required: string[]; properties: Record<string, unknown> }> };
  const keys = [...Object.keys(COMPANY), "services", "contact"].sort();
  assert.deepEqual([...schemas.Company.required].sort(), keys);
  assert.deepEqual(Object.keys(schemas.Company.properties).sort(), keys);
});

test("L5: the Organization has a country, an area served, and a founder with one profile", async () => {
  const block = (await read("index.html")).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(block, "no structured data");
  const graph: Record<string, unknown>[] = JSON.parse(block[1])["@graph"];
  const organization = graph.find((node) => node["@type"] === "Organization");
  assert.ok(organization, "no Organization");
  // The country only: no street, city, or state is published.
  assert.deepEqual(organization.address, { "@type": "PostalAddress", addressCountry: "US" });
  assert.deepEqual(organization.areaServed, { "@type": "Country", name: COMPANY.areaServed });
  assert.deepEqual(organization.founder, {
    "@type": "Person",
    name: COMPANY.founder,
    sameAs: ["https://github.com/jaredsburrows"],
  });
});

test("L6: the founder's name is the one link to the founder's site, on the page, in its markdown copy, and in llms.txt", async () => {
  const html = await read("index.html");
  const paragraph = html.match(/<p class="contact-location">([\s\S]*?)<\/p>/)?.[1] ?? "";
  const links = [...paragraph.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)];
  assert.equal(links.length, 1, "the founder sentence needs exactly one link");
  const [[, attributes, name]] = links;
  assert.equal(textOf(name), COMPANY.founder);
  // As the page's other external links, and followed: no nofollow.
  assert.equal(attributes.replace(/\s+/g, " ").trim(), `href="${FOUNDER_SITE}" target="_blank" rel="noopener"`);
  assert.equal(html.split("jaredsburrows.com").length, 2, "index.html names the founder's site more than once");
  for (const path of ["index.md", "llms.txt"]) {
    const text = await read(path);
    const sentence = `Founded by [${COMPANY.founder}](${FOUNDER_SITE}). ${LOCATION}`;
    assert.equal(text.split("\n").filter((line) => line === sentence).length, 1, path);
    assert.equal(text.split("jaredsburrows.com").length, 2, `${path} names the founder's site more than once`);
  }
});
