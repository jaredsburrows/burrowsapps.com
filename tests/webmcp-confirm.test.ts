// The WebMCP tool prepares a message and never sends one: it fills in the form,
// asks the visitor to review it, and leaves the sending to the visitor's submit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { TURNSTILE_TOKEN, createFakeDom, plain } from "./support/fake-dom.ts";
import type { FakeDom, FakeDomOptions } from "./support/fake-dom.ts";

const REPO = new URL("../", import.meta.url);
const VALID = { name: "Ada Lovelace", email: "ada@example.com", message: "I would like an Android app." };
const OTHER = { name: "Someone Else", email: "else@example.com", message: "Other text" };
const REVIEW = 'Your assistant filled in this form. Nothing has been sent yet. Review it, then press "Send message".';

type Result = { status: string; message: string; errors?: Record<string, string> };
type Tool = { title: string; description: string; execute: (input: unknown) => Promise<Result> };

// A call must answer without waiting for anything: one that waits, as a send does
// for a token, fails here instead of hanging the test.
const answered = (call: Promise<Result>): Promise<Result> =>
  Promise.race([
    call,
    new Promise<never>((_resolve, reject) => {
      setImmediate(() => reject(new Error("the tool call is waiting for something")));
    }),
  ]);

const pageWithTool = (options: FakeDomOptions = {}): { dom: FakeDom; tool: Tool } => {
  const tools: Tool[] = [];
  const dom = createFakeDom({
    fakeTimers: true,
    ...options,
    documentModelContext: { registerTool: (tool: Tool) => void tools.push(tool) },
  });
  dom.run();
  const [tool] = tools;
  return { dom, tool: { ...tool, execute: (input) => answered(tool.execute(input)) } };
};

const values = (dom: FakeDom) => ({
  name: dom.fields.name.value,
  email: dom.fields.email.value,
  message: dom.fields.message.value,
});

const posted = (dom: FakeDom): Record<string, string>[] => dom.fetchCalls.map(({ init }) => JSON.parse(init.body));

test("a valid call fills in the form, asks for a review, and sends nothing even with a token ready", async () => {
  const { dom, tool } = pageWithTool();
  const result = plain(await tool.execute({ ...VALID }));
  assert.equal(result.status, "awaiting_confirmation");
  assert.match(result.message, /nothing has been sent/);
  assert.match(result.message, /press "Send message"/);
  assert.deepEqual(values(dom), VALID);
  assert.equal(dom.status.className, "form-status");
  assert.equal(dom.status.innerHTML, REVIEW);
  // The status is the form's last line, under the button: with it at the bottom of a
  // phone's screen, both are in view. The top of the form would hide them.
  assert.deepEqual(plain(dom.status.scrolls), [{ block: "end" }]);
  await dom.advance(60000);
  assert.equal(dom.fetchCalls.length, 0);
});

test("the button stays ready for the visitor after a call", async () => {
  const { dom, tool } = pageWithTool();
  await tool.execute({ ...VALID });
  assert.equal(dom.submit.disabled, false);
  assert.equal(dom.submit.textContent, "Send message");
});

test("the visitor's submit after a call sends the message once and replaces the review status", async () => {
  const { dom, tool } = pageWithTool();
  await tool.execute({ ...VALID });
  await dom.submitForm();
  assert.deepEqual(posted(dom), [{ ...VALID, company: "", "cf-turnstile-response": TURNSTILE_TOKEN }]);
  assert.equal(dom.status.className, "form-status ok");
});

test("what the visitor changes during the review is what gets sent", async () => {
  const { dom, tool } = pageWithTool();
  await tool.execute({ ...VALID });
  dom.fields.message.value = "I would like an iOS app.";
  await dom.submitForm();
  assert.equal(posted(dom)[0].message, "I would like an iOS app.");
});

test("a call starts loading the check without waiting for it", async () => {
  const { dom, tool } = pageWithTool({ lazy: true });
  assert.equal(dom.scripts.length, 0);
  const result = await tool.execute({ ...VALID });
  assert.equal(result.status, "awaiting_confirmation");
  assert.equal(dom.scripts.length, 1);
  assert.equal(dom.pendingTimers(), 0, "the call is waiting for a token");
});

test("a check that cannot load for the call is loaded again by the visitor's submit", async () => {
  const { dom, tool } = pageWithTool({ lazy: true });
  await tool.execute({ ...VALID });
  dom.failScriptLoad();
  const sending = dom.submitForm();
  dom.finishScriptLoad();
  dom.solveTurnstile();
  await dom.advance(15000);
  await sending;
  assert.equal(dom.scriptsAppended, 2);
  assert.equal(posted(dom).length, 1);
});

test("a second call before the visitor submits replaces the first draft and still sends nothing", async () => {
  const { dom, tool } = pageWithTool();
  await tool.execute({ ...VALID });
  assert.equal((await tool.execute({ ...OTHER })).status, "awaiting_confirmation");
  assert.deepEqual(values(dom), OTHER);
  assert.equal(dom.fetchCalls.length, 0);
});

test("an invalid call asks for no review and leaves an earlier draft with its request for one", async () => {
  const { dom, tool } = pageWithTool({ lazy: true });
  const first = plain(await tool.execute({ ...VALID, email: "nope" }));
  assert.equal(first.status, "invalid");
  assert.deepEqual(Object.keys(first.errors ?? {}), ["email"]);
  assert.equal(dom.status.innerHTML, "");
  assert.deepEqual(dom.status.scrolls, []);
  assert.equal(dom.scripts.length, 0);
  await tool.execute({ ...VALID });
  assert.equal(dom.status.innerHTML, REVIEW);
  assert.equal((await tool.execute({ ...OTHER, message: "" })).status, "invalid");
  assert.deepEqual(values(dom), VALID);
  assert.equal(dom.status.innerHTML, REVIEW);
  assert.equal(dom.fetchCalls.length, 0);
});

test("a call while the visitor's message is being sent is busy and changes nothing on the page", async () => {
  const { dom, tool } = pageWithTool({ lazy: true });
  Object.assign(dom.fields.name, { value: VALID.name });
  Object.assign(dom.fields.email, { value: VALID.email });
  Object.assign(dom.fields.message, { value: VALID.message });
  const sending = dom.submitForm();
  const status = dom.status.innerHTML;
  assert.match(status, /security check/);
  assert.equal((await tool.execute({ ...OTHER })).status, "busy");
  assert.deepEqual(values(dom), VALID);
  assert.equal(dom.status.innerHTML, status);
  assert.equal(dom.submit.disabled, true);
  assert.deepEqual(dom.status.scrolls, []);
  dom.finishScriptLoad();
  dom.solveTurnstile();
  await dom.advance(15000);
  await sending;
  assert.equal(posted(dom).length, 1);
  assert.equal(posted(dom)[0].message, VALID.message);
  assert.equal((await tool.execute({ ...OTHER })).status, "awaiting_confirmation");
});

test("text from an agent never reaches the status as markup", async () => {
  const { dom, tool } = pageWithTool();
  await tool.execute({ ...VALID, name: "<b>Ada</b>", message: "<img src=x>" });
  assert.equal(dom.status.innerHTML, REVIEW);
});

test("the tool says that it does not send, and every document that describes it agrees", async () => {
  const { tool } = pageWithTool();
  assert.match(tool.description, /does not send/);
  assert.doesNotMatch(tool.title, /\bsend\b/i);
  for (const path of ["auth.md", "developers.md", "README.md", ".well-known/agent-skills/contact-burrows-applications/SKILL.md"]) {
    const line = (await readFile(new URL(path, REPO), "utf8")).split("\n").find((text) => text.includes("`send_contact_message`"));
    assert.ok(line, `${path} does not name the tool`);
    assert.match(line, /\bfills in\b/, path);
    assert.match(line, /press(?:es)? "Send message"|leaves sending to the visitor/, path);
    assert.doesNotMatch(line, /\bsubmits\b/, path);
  }
});

test("the status is the form's last line, straight after the button", async () => {
  const html = await readFile(new URL("index.html", REPO), "utf8");
  assert.match(html, /<button type="submit" id="cf-submit">[^<]*<\/button>\s*<p [^>]*id="cf-status"[^>]*><\/p>\s*<\/form>/);
});
