// /llms.txt: a short guide to the site for language models, in the form that
// https://llmstxt.org/ describes, linking the markdown copy of every page.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { COMPANY, CONTACT, SERVICES } from "../workers/agent-readiness/facts.ts";
import { PAGES } from "../workers/agent-readiness/handler.ts";
import { publishedPaths, site } from "./support/static-site.ts";

const SITE = "https://burrowsapps.com";
const text = await readFile(new URL("../llms.txt", import.meta.url), "utf8");
const lines = text.split("\n").filter((line) => line !== "");
const links = [...text.matchAll(/^- \[([^\]]+)\]\(([^)\s]+)\): (\S.*)$/gm)].map(([, name, url]) => ({ name, url }));

test("LT1: the file is a title, a summary, prose, then sections that are lists of links with notes", () => {
  assert.equal(lines[0], `# ${COMPANY.name}`);
  assert.equal(lines[1], `> ${COMPANY.description}`);
  assert.equal(lines.filter((line) => line.startsWith("# ")).length, 1);
  const first = lines.findIndex((line) => line.startsWith("## "));
  for (const line of lines.slice(2, first)) assert.doesNotMatch(line, /^(?:#|>|- )/);
  for (const line of lines.slice(first)) assert.match(line, /^(?:## \S.*|- \[[^\]]+\]\(https:[^)\s]+\): \S.*)$/);
  // "Optional" is the section a reader may skip, so it comes last.
  assert.deepEqual(lines.filter((line) => line.startsWith("## ")), ["## Company", "## Services", "## Developers", "## Optional"]);
});

test("LT2: it links the markdown copy of every page and every other markdown file but the skill, each once", () => {
  const urls = links.map(({ url }) => url);
  assert.equal(new Set(urls).size, urls.length);
  const files = publishedPaths().filter((path) => path.endsWith(".md") && !path.endsWith("SKILL.md")).map((path) => `${SITE}/${path}`);
  assert.deepEqual([...urls].sort(), [...files, `${SITE}/api/v1/openapi.json`].sort());
  for (const page of Object.values(PAGES)) assert.ok(urls.includes(`${SITE}${page.markdown}`), page.markdown);
});

test("LT3: every link is answered, as markdown unless it is the OpenAPI document", async () => {
  for (const { url } of links) {
    const response = await site(new Request(url));
    assert.equal(response.status, 200, url);
    const expected = url.endsWith(".md") ? /^text\/markdown/ : /openapi\+json/;
    assert.match(response.headers.get("Content-Type") ?? "", expected, url);
  }
});

test("LT4: what it says about the company is in the facts", () => {
  assert.ok(text.includes(`Founded by [${COMPANY.founder}](https://jaredsburrows.com/). ${COMPANY.location}`));
  assert.ok(text.includes(CONTACT.form) && text.includes(CONTACT.email));
  assert.equal(SERVICES.length, 9, "llms.txt says nine services");
});

test("LT5: it is served as UTF-8 text without running the Worker", async () => {
  const response = await site(new Request(`${SITE}/llms.txt`));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "text/plain; charset=utf-8");
  assert.equal(await response.text(), text);
});
