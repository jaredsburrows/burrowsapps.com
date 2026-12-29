// The contact form's optional selects: what they add to the message, that the
// result always fits what the contact Worker accepts, and the WebMCP fields.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createFakeDom, plain } from "./support/fake-dom.ts";
import type { FakeDom } from "./support/fake-dom.ts";
import { ruleFor, rulesOf } from "./support/css-rules.ts";
import { textOf } from "./support/html-text.ts";
import { CONTACT } from "../workers/agent-readiness/facts.ts";

const read = (path: string): Promise<string> => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const VALID = { name: "Ada Lovelace", email: "ada@example.com", message: "I would like an app." };
const CHOICES = { projectType: "Mobile app", platform: "Android and iOS", timeline: "Within 3 months" };
const REPLY_TIME = "I usually reply within one business day.";

type Tool = {
  inputSchema: { properties: Record<string, { enum?: string[]; maxLength?: number }>; required: string[] };
  execute: (input: unknown) => Promise<{ status: string; errors?: Record<string, string> }>;
};

const page = (): { dom: FakeDom; tool: Tool } => {
  const tools: Tool[] = [];
  const dom = createFakeDom({ documentModelContext: { registerTool: (tool: Tool) => void tools.push(tool) } });
  dom.run();
  for (const [name, value] of Object.entries(VALID)) dom.fields[name as keyof typeof VALID].value = value;
  return { dom, tool: tools[0] };
};

const choose = (dom: FakeDom, choices: Record<string, string>): void => {
  for (const [name, value] of Object.entries(choices)) {
    dom.selects[name].value = value;
    assert.equal(dom.selects[name].value, value, `${value} is not a choice`);
  }
};

const chosen = (dom: FakeDom): Record<string, string> =>
  Object.fromEntries(Object.entries(dom.selects).map(([name, { value }]) => [name, value]));

const longestChoices = (dom: FakeDom): Record<string, string> =>
  Object.fromEntries(Object.entries(dom.selects).map(([name, { options }]) => [
    name,
    options.map(({ value }) => value).reduce((a, b) => (b.length > a.length ? b : a)),
  ]));

const NOTHING = { projectType: "", platform: "", timeline: "" };
const posted = (dom: FakeDom, index = 0): Record<string, string> => JSON.parse(dom.fetchCalls[index].init.body);

test("the form has three optional selects, each labeled and empty until chosen", async () => {
  const form = (await read("index.html")).match(/<form id="contact-form"[\s\S]*?<\/form>/)?.[0] ?? "";
  const selects = [...form.matchAll(/<select id="([^"]+)" name="([^"]+)">\s*<option value="">([^<]+)<\/option>/g)];
  assert.deepEqual(selects.map(([, , name]) => name), Object.keys(CHOICES));
  assert.equal(form.match(/<select\b/g)?.length, 3, "a select is required or has no empty first choice");
  for (const [, id] of selects) {
    assert.match(form, new RegExp(`<label for="${id}">[A-Z ]+ \\(OPTIONAL\\)</label>`));
  }
});

test("the choices go above the message, one per line", async () => {
  const { dom } = page();
  choose(dom, CHOICES);
  await dom.submitForm();
  assert.equal(
    posted(dom).message,
    "Project type: Mobile app\nPlatform: Android and iOS\nTimeline: Within 3 months\n\nI would like an app.",
  );
  assert.deepEqual(Object.keys(posted(dom)).sort(), ["cf-turnstile-response", "company", "email", "message", "name"]);
});

test("only what was chosen is added, and nothing chosen adds nothing", async () => {
  const { dom } = page();
  choose(dom, { platform: "Web" });
  await dom.submitForm();
  assert.equal(posted(dom).message, "Platform: Web\n\nI would like an app.");
  assert.deepEqual(chosen(dom), NOTHING, "a sent message leaves its choices behind");
  dom.fields.name.value = VALID.name;
  dom.fields.email.value = VALID.email;
  dom.fields.message.value = VALID.message;
  await dom.submitForm();
  assert.equal(posted(dom, 1).message, VALID.message);
});

test("choices do not stand in for a message", async () => {
  const { dom } = page();
  choose(dom, CHOICES);
  dom.fields.message.value = "  \n ";
  await dom.submitForm();
  assert.equal(dom.fetchCalls.length, 0);
  assert.equal(dom.errors["cf-message-error"].textContent, "Please enter a message.");
});

test("a failed send keeps the choices, and the retry adds them once", async () => {
  const { dom } = page();
  choose(dom, CHOICES);
  dom.fetchBehavior = "not-ok";
  await dom.submitForm();
  assert.deepEqual(chosen(dom), CHOICES);
  assert.equal(dom.fields.message.value, VALID.message, "the lines were written into the message box");
  dom.fetchBehavior = "ok";
  await dom.submitForm();
  assert.equal(posted(dom, 1).message, posted(dom).message);
});

test("the longest message with the longest choices fits the contact Worker's limit", async () => {
  const limit = Number((await read("workers/contact/index.js")).match(/const MAX_MESSAGE = (\d+);/)?.[1]);
  assert.ok(limit > 0);
  const { dom } = page();
  choose(dom, longestChoices(dom));
  dom.fields.message.value = "x".repeat(dom.fields.message.maxLength);
  await dom.submitForm();
  assert.ok(posted(dom).message.length > dom.fields.message.maxLength);
  assert.ok(posted(dom).message.length <= limit, `${posted(dom).message.length} characters`);
});

// maxlength stops typing, not a value set from script by an extension or an assistant.
test("a message set past its limit is refused with its own error, before the contact Worker would", async () => {
  const { dom } = page();
  choose(dom, longestChoices(dom));
  dom.fields.message.value = "x".repeat(4990);
  await dom.submitForm();
  assert.equal(dom.fetchCalls.length, 0);
  assert.equal(dom.errors["cf-message-error"].textContent, "Must be at most 4800 characters.");
  assert.equal(dom.fields.message.invalid, true);
  assert.equal(dom.fields.message.focused, 1);
  assert.equal(dom.fields.message.value.length, 4990, "the visitor's message was cut");
  dom.fields.message.value = "x".repeat(4800);
  await dom.submitForm();
  assert.equal(dom.fetchCalls.length, 1);
});

for (const [name, limit] of [["name", 200], ["email", 254]] as const) {
  test(`a ${name} over ${limit} characters is refused on submit`, async () => {
    const { dom } = page();
    dom.fields[name].value = "a".repeat(limit) + "@b.co";
    await dom.submitForm();
    assert.equal(dom.fetchCalls.length, 0);
    assert.equal(dom.errors[`cf-${name}-error`].textContent, `Must be at most ${limit} characters.`);
  });
}

for (const [label, input] of [
  ["an unknown choice", { ...VALID, ...CHOICES, platform: "Blockchain" }],
  ["a bad email", { ...VALID, ...CHOICES, email: "nope" }],
  ["a message over the limit", { ...VALID, ...CHOICES, message: "x".repeat(4801) }],
  ["nothing at all", undefined],
] as const) {
  test(`a tool call with ${label} leaves the visitor's own draft exactly as it was`, async () => {
    const { dom, tool } = page();
    const draft = { name: " Grace", email: "grace@", message: "Half-written " };
    for (const [name, value] of Object.entries(draft)) dom.fields[name as keyof typeof draft].value = value;
    choose(dom, { platform: "Web", timeline: "Just exploring" });
    dom.errors["cf-email-error"].textContent = "Please enter a valid email address.";
    dom.status.innerHTML = "An earlier status.";
    assert.equal((await tool.execute(input)).status, "invalid");
    for (const [name, value] of Object.entries(draft)) assert.equal(dom.fields[name as keyof typeof draft].value, value);
    assert.deepEqual(chosen(dom), { projectType: "", platform: "Web", timeline: "Just exploring" });
    assert.equal(dom.errors["cf-email-error"].textContent, "Please enter a valid email address.");
    assert.equal(dom.status.innerHTML, "An earlier status.");
    assert.deepEqual(Object.values(dom.fields).map(({ focused }) => focused), [0, 0, 0, 0]);
  });
}

test("a tool call that fills the form clears the errors of the draft before it", async () => {
  const { dom, tool } = page();
  dom.fields.email.value = "nope";
  await dom.submitForm();
  assert.equal(dom.fields.email.invalid, true);
  assert.equal((await tool.execute({ ...VALID })).status, "awaiting_confirmation");
  assert.equal(dom.fields.email.invalid, false);
  assert.equal(dom.errors["cf-email-error"].textContent, "");
});

test("the message limit is the same in the form, the facts, the tool, and SKILL.md", async () => {
  const { dom, tool } = page();
  const limit = dom.fields.message.maxLength;
  assert.equal(CONTACT.formFields.message.maxLength, limit);
  assert.equal(tool.inputSchema.properties.message.maxLength, limit);
  const skill = await read(".well-known/agent-skills/contact-burrows-applications/SKILL.md");
  assert.ok(skill.includes(`\`message\`: what the sender wants to discuss, up to ${limit.toLocaleString("en-US")} characters`));
});

test("the tool offers the form's own choices as optional fields", () => {
  const { dom, tool } = page();
  for (const [name, { options }] of Object.entries(dom.selects)) {
    assert.deepEqual(plain(tool.inputSchema.properties[name].enum), options.map(({ value }) => value).slice(1));
    assert.ok(!tool.inputSchema.required.includes(name));
  }
});

test("the tool selects the given choices, and the visitor's submit sends them", async () => {
  const { dom, tool } = page();
  assert.equal((await tool.execute({ ...VALID, ...CHOICES })).status, "awaiting_confirmation");
  assert.deepEqual(chosen(dom), CHOICES);
  assert.equal(dom.fetchCalls.length, 0);
  await dom.submitForm();
  assert.match(posted(dom).message, /^Project type: Mobile app\n/);
});

test("a call without choices clears the ones from before", async () => {
  const { dom, tool } = page();
  choose(dom, CHOICES);
  assert.equal((await tool.execute({ ...VALID })).status, "awaiting_confirmation");
  assert.deepEqual(chosen(dom), NOTHING);
});

for (const value of ["Blockchain", 7, ["Web"], { value: "Web" }]) {
  test(`the tool refuses ${JSON.stringify(value)} as a platform and names the choices`, async () => {
    const { dom, tool } = page();
    const result = plain(await tool.execute({ ...VALID, platform: value }));
    assert.equal(result.status, "invalid");
    assert.deepEqual(Object.keys(result.errors ?? {}), ["platform"]);
    assert.match(result.errors?.platform ?? "", /Android and iOS; Web;/);
    assert.equal(dom.selects.platform.value, "");
    assert.equal(dom.status.innerHTML, "");
  });
}

test("the reply time is stated before the button and in the success status", async () => {
  const html = await read("index.html");
  const note = html.match(/<p class="form-note">([\s\S]*?)<\/p>\s*<button type="submit"/);
  assert.equal(textOf(note?.[1] ?? ""), REPLY_TIME);
  const { dom } = page();
  await dom.submitForm();
  assert.equal(dom.status.innerHTML, `Message sent. ${REPLY_TIME}`);
});

test("the selects share the other fields' look and are at least 44px tall", async () => {
  const rules = rulesOf(await read("static/css/home.css"));
  for (const suffix of ["", ":focus"]) {
    const shared = rules.find(({ selectors }) => selectors.includes(`.field input${suffix}`));
    assert.ok(shared?.selectors.includes(`.field select${suffix}`), `.field select${suffix}`);
  }
  assert.equal(ruleFor(rules, ".field select", "@media (pointer: coarse)").get("font-size"), "16px");
  // Without appearance: none, Safari draws its own 22px control and ignores the height.
  assert.ok(rules.some(({ media, selectors, declarations }) =>
    media === null && selectors.includes(".field select")
    && declarations.get("min-height") === "44px" && declarations.get("appearance") === "none"));
});

test("every gap between two rows of the form is the same 18px, the one above the selects too", async () => {
  const rules = rulesOf(await read("static/css/home.css"));
  assert.equal(ruleFor(rules, ".field").get("margin-bottom"), "8px");
  assert.equal(ruleFor(rules, ".field-row + .field-row").get("margin-top"), "10px");
  assert.equal(ruleFor(rules, ".prompts").get("margin-bottom"), "10px");
});
