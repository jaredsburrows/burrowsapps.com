// The developers page. Its text is compared with developers.md by the parity
// test; here every example on it is run against the Worker or the form's script,
// so what a reader copies works.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { SERVICES } from "../workers/agent-readiness/facts.ts";
import { TOOLS } from "../workers/agent-readiness/mcp.ts";
import { SKILLS } from "../workers/agent-readiness/a2a.ts";
import { ruleFor, rulesOf } from "./support/css-rules.ts";
import { createFakeDom } from "./support/fake-dom.ts";
import { decodeEntities, mainOf, stripTags, textOf } from "./support/html-text.ts";
import { HTML_PAGES } from "./support/pages.ts";
import { resolveSiteUrl } from "./support/site-map.ts";
import { site } from "./support/static-site.ts";

const SITE = "https://burrowsapps.com";
const read = async (path: string): Promise<string> => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const main = mainOf(await read("developers.html"));
const markdown = await read("developers.md");

type Example = { language: string; code: string };
const fences: Example[] = [...markdown.matchAll(/^```([a-z]+)\n([\s\S]*?)\n```$/gm)].map(([, language, code]) => ({ language, code }));
const examples = (language: string): string[] => fences.filter((fence) => fence.language === language).map(({ code }) => code);

// A curl command as the shell would split it: single quotes and a backslash at
// the end of a line are the only syntax the examples use.
const curlRequest = (command: string): Request => {
  const words = [...command.replace(/\\\n/g, " ").matchAll(/'([^']*)'|([^\s']+)/g)].map(([, quoted, bare]) => quoted ?? bare);
  assert.equal(words.shift(), "curl");
  const headers = new Headers();
  let url: string | undefined;
  let body: string | undefined;
  while (words.length > 0) {
    const word = words.shift() as string;
    if (word === "-s") continue;
    if (word === "-H" || word === "-d") {
      const value = words.shift() ?? assert.fail(`${word} has no value`);
      if (word === "-d") body = value;
      else headers.append(value.slice(0, value.indexOf(":")), value.slice(value.indexOf(":") + 1).trim());
    } else {
      assert.match(word, /^https:/, `unknown curl argument ${word}`);
      assert.equal(url, undefined, "two addresses");
      url = word;
    }
  }
  return new Request(url ?? assert.fail("no address"), { method: body === undefined ? "GET" : "POST", headers, body });
};

test("DP1: the code blocks of the page and of developers.md are the same, spaces included", () => {
  const blocks = [...main.matchAll(/<pre\b[^>]*><code>([\s\S]*?)<\/code><\/pre>/g)].map(([, code]) => decodeEntities(stripTags(code)));
  assert.equal(blocks.length, main.match(/<pre\b/g)?.length);
  assert.deepEqual(blocks, fences.map(({ code }) => code));
  assert.deepEqual([...new Set(fences.map(({ language }) => language))].sort(), ["js", "json", "sh"]);
});

test("DP2: every curl example is answered with a result", async () => {
  const answers: Record<string, any>[] = [];
  for (const command of examples("sh")) {
    const request = curlRequest(command);
    const response = await site(request);
    assert.equal(response.status, 200, command);
    const answer = await response.json();
    assert.equal(answer.error, undefined, command);
    answers.push(answer);
  }
  assert.equal(answers.length, 4);
  const [company, call, tools, reply] = answers;
  assert.equal(company.name, "Burrows Applications");
  assert.equal(call.result.isError, false);
  assert.deepEqual(call.result.structuredContent.services, JSON.parse(JSON.stringify(SERVICES)));
  assert.equal(tools.result.resultType, "complete", "not answered as protocol version 2026-07-28");
  assert.equal(tools.result.tools.length, TOOLS.length);
  const { message } = reply.result;
  assert.equal(message.metadata.skillId, "services");
  assert.ok(message.parts.length === 2 && typeof message.parts[0].text === "string" && message.parts[1].data, "not a text part and a JSON part");
});

test("DP3: the JavaScript example prints a line for each service", async () => {
  const [code, ...rest] = examples("js");
  assert.deepEqual(rest, []);
  const lines: string[] = [];
  await runInNewContext(`(async () => {\n${code}\n})()`, {
    fetch: (url: string) => site(new Request(url)),
    console: { log: (line: string) => void lines.push(line) },
  });
  assert.deepEqual(lines, SERVICES.map(({ category, name }) => `${category}: ${name}`));
});

type Tool = { name: string; execute: (input: unknown) => Promise<{ status: string; errors?: Record<string, string> }> };

test("DP4: the WebMCP example fills in the form and waits for the person, and a bad value is named", async () => {
  const [example, ...rest] = examples("json");
  assert.deepEqual(rest, []);
  const input = JSON.parse(example);
  const tools: Tool[] = [];
  const dom = createFakeDom({ fakeTimers: true, documentModelContext: { registerTool: (tool: Tool) => void tools.push(tool) } });
  dom.run();
  assert.ok(markdown.includes(`\`${tools[0].name}\``));
  assert.equal((await tools[0].execute(input)).status, "awaiting_confirmation");
  assert.equal(dom.fields.message.value, input.message);
  assert.deepEqual(Object.entries(dom.selects).map(([name, { value }]) => [name, value]), ["projectType", "platform", "timeline"].map((name) => [name, input[name]]));
  assert.equal(dom.fetchCalls.length, 0);
  const refused = await tools[0].execute({ ...input, platform: "Toaster" });
  assert.equal(refused.status, "invalid");
  assert.deepEqual(Object.keys(refused.errors ?? {}), ["platform"]);
});

test("DP5: the page names every MCP tool and every A2A skill", () => {
  const code = [...main.matchAll(/<code>([^<]*)<\/code>/g)].map(([, text]) => text);
  for (const name of [...TOOLS.map((tool) => tool.name), ...SKILLS.map((skill) => skill.id)]) assert.ok(code.includes(name), name);
});

test("DP6: a refused request is what the page says: 429 with Retry-After after 60 in a minute", async () => {
  assert.ok(textOf(main).includes("60 requests a minute for each IP address. A 429 response carries Retry-After."));
  const { makeBaseEnv } = await import("../workers/agent-readiness/testing.ts");
  const env = makeBaseEnv();
  const ask = (): Promise<Response> => site(new Request(`${SITE}/api/v1/status`, { headers: { "CF-Connecting-IP": "192.0.2.1" } }), env);
  for (let count = 0; count < 60; count += 1) assert.equal((await ask()).status, 200);
  const refused = await ask();
  assert.equal(refused.status, 429);
  assert.ok(refused.headers.has("Retry-After"));
});

test("DP7: every link in the page resolves, and its breadcrumb and title are its own", async () => {
  const links = [...main.matchAll(/<a href="([^"]+)"/g)].map(([, href]) => href).filter((href) => !href.startsWith("mailto:"));
  assert.ok(links.length >= 5);
  for (const href of links) assert.notEqual(resolveSiteUrl(href), null, href);
  const html = await read("developers.html");
  const data = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.deepEqual(JSON.parse(data?.[1] ?? "null"), {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name: "Developers", item: `${SITE}/developers.html` },
    ],
  });
  const titles = await Promise.all(HTML_PAGES.map(async (page) => (await read(page)).match(/<title>([^<]+)<\/title>/)?.[1]));
  assert.equal(new Set(titles).size, titles.length);
});

test("DP8: a long line of code scrolls inside its block, which the keyboard can reach", async () => {
  assert.equal(ruleFor(rulesOf(await read("static/css/home.css")), ".page pre").get("overflow-x"), "auto");
  for (const [tag] of main.matchAll(/<pre\b[^>]*>/g)) assert.match(tag, /^<pre tabindex="0" role="group" aria-label="[^"]+">$/);
});

test("DP9: a name or a path in a sentence is not broken across lines", async () => {
  assert.equal(ruleFor(rulesOf(await read("static/css/home.css")), ".page p code").get("white-space"), "nowrap");
});

test("DP10: on phones the copyright has its own line, and from 375px the links under it are one list", async () => {
  const rules = rulesOf(await read("static/css/home.css"));
  const copyright = ruleFor(rules, ".footer-group > span", "@media (max-width: 480px)");
  assert.equal(copyright.get("flex"), "0 0 100%");
  assert.equal(copyright.get("padding-top"), "14px");
  const oneList = "@media (min-width: 375px) and (max-width: 480px)";
  assert.equal(ruleFor(rules, ".footer-row", oneList).get("justify-content"), "flex-start");
  assert.equal(ruleFor(rules, ".footer-group", oneList).get("display"), "contents");
});

test("DP11: the description says that only the API, MCP, and A2A are read-only, since the WebMCP tool fills in a form", async () => {
  const html = await read("developers.html");
  const descriptions = [...html.matchAll(/(?:name|property)="(?:og:|twitter:)?description"\s+content="([^"]+)"/g)].map(([, text]) => text);
  assert.equal(descriptions.length, 3);
  assert.equal(new Set(descriptions).size, 1);
  assert.match(descriptions[0], /No login, and the API, MCP, and A2A are read-only\.$/);
  assert.ok(descriptions[0].length <= 160);
});
