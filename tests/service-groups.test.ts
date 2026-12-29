// The services in their three groups, and the "How I work" steps after them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ANSWERS } from "../workers/agent-readiness/a2a.ts";
import { openapi } from "../workers/agent-readiness/api.ts";
import { SERVICES, SERVICE_CATEGORIES } from "../workers/agent-readiness/facts.ts";
import { ruleFor, rulesOf } from "./support/css-rules.ts";
import { collapse, textOf } from "./support/html-text.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

const GROUPS: readonly { category: string; ids: readonly string[] }[] = [
  { category: "Mobile apps", ids: ["ios", "android", "kotlin-multiplatform", "platform-migration"] },
  { category: "Web and AI", ids: ["web", "seo", "ai-integration"] },
  { category: "Existing code", ids: ["code-modernization", "security-analysis"] },
];

const STEPS = ["Describe it.", "Scope and quote.", "Build in the open.", "Launch and hand over."];

// The heading or label lines that open a group in a text, and the names under each.
const groupsIn = (text: string, category: (line: string) => string | null, name: (line: string) => string | null) => {
  const groups: { category: string; names: string[] }[] = [];
  for (const line of text.split("\n")) {
    const label = category(line);
    const item = name(line);
    if (label !== null && SERVICE_CATEGORIES.includes(label)) groups.push({ category: label, names: [] });
    else if (item !== null && SERVICES.some((service) => service.name === item)) groups.at(-1)?.names.push(item);
  }
  return groups;
};

const EXPECTED = GROUPS.map(({ category, ids }) => ({
  category,
  names: ids.map((id) => SERVICES.find((service) => service.id === id)?.name),
}));

const capture = (pattern: RegExp) => (line: string): string | null => line.match(pattern)?.[1] ?? null;

test("SG1: the facts put each service in its category, with the categories in page order", () => {
  assert.deepEqual(SERVICE_CATEGORIES, GROUPS.map(({ category }) => category));
  assert.deepEqual(
    SERVICES.map(({ id, category }) => ({ id, category })),
    GROUPS.flatMap(({ category, ids }) => ids.map((id) => ({ id, category }))),
  );
});

test("SG2: the homepage shows each category as an <h3> over its own cards", async () => {
  const groups = (await read("index.html"))
    .split('<div class="service-group">')
    .slice(1)
    .map((part) => ({
      category: textOf(part.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? ""),
      ids: [...part.matchAll(/<article class="service" id="service-([a-z-]+)">/g)].map(([, id]) => id),
    }));
  assert.deepEqual(groups, GROUPS);
});

test("SG3: index.md, the agent skill, and the A2A answer group the services the same way", async () => {
  assert.deepEqual(groupsIn(await read("index.md"), capture(/^### (.+)$/), capture(/^#### (.+)$/)), EXPECTED);
  const skill = await read(".well-known/agent-skills/contact-burrows-applications/SKILL.md");
  assert.deepEqual(groupsIn(skill, capture(/^(.+):$/), capture(/^- (.+)$/)), EXPECTED);
  const answer = ANSWERS.services().text.split("\n").map((line) => {
    const service = SERVICES.find(({ name, description }) => line === `- ${name}: ${description}`);
    return service ? `- ${service.name}` : line;
  });
  assert.deepEqual(groupsIn(answer.join("\n"), capture(/^(.+):$/), capture(/^- (.+)$/)), EXPECTED);
});

test("SG4: the OpenAPI Service schema requires a category and lists the ones in use", () => {
  const { schemas } = openapi().components as { schemas: Record<string, { required: string[]; properties: Record<string, unknown> }> };
  assert.ok(schemas.Service.required.includes("category"));
  assert.deepEqual(schemas.Service.properties.category, { type: "string", enum: SERVICE_CATEGORIES });
  assert.deepEqual(Object.keys(schemas.Service.properties).sort(), Object.keys(SERVICES[0]).sort());
});

const steps = async (): Promise<{ title: string; text: string }[]> => {
  const list = (await read("index.html")).match(/<div class="process" id="how-i-work">\s*<h3>How I work\.<\/h3>\s*<ol class="steps" role="list">([\s\S]*?)<\/ol>/);
  assert.ok(list, "no How I work list");
  return [...list[1].matchAll(/<li><strong>([^<]*)<\/strong>([\s\S]*?)<\/li>/g)].map(([, title, text]) => ({ title, text: collapse(text) }));
};

test("SG5: How I work is four steps, and index.md numbers them in the same order", async () => {
  const found = await steps();
  assert.deepEqual(found.map(({ title }) => title), STEPS);
  const numbered = (await read("index.md")).split("\n").filter((line) => /^\d+\. /.test(line));
  assert.deepEqual(numbered, found.map(({ title, text }, index) => `${index + 1}. **${title}** ${text}`));
});

test("SG6: the steps promise no date, price, or amount, and do not suggest open source", async () => {
  for (const { title, text } of await steps()) {
    assert.doesNotMatch(text, /\d|\$|\b(?:free|fixed|always|never|days?|weeks?|months?|public|open source)\b/i, title);
  }
});

test("SG7: on phones the cards and the steps are one column", async () => {
  const rules = rulesOf(await read("static/css/home.css"));
  for (const selector of [".service-grid", ".steps"]) {
    assert.equal(ruleFor(rules, selector, "@media (max-width: 620px)").get("grid-template-columns"), "1fr", selector);
  }
  assert.equal(ruleFor(rules, ".service-group", "@media (max-width: 980px)").get("grid-template-columns"), "1fr");
});

test("SG8: a card heading that wraps splits evenly, with no word left alone", async () => {
  const rules = rulesOf(await read("static/css/home.css"));
  assert.equal(ruleFor(rules, ".service h4").get("text-wrap"), "balance");
});
