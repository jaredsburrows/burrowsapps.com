// Turnstile's script is loaded when the visitor nears or touches the contact
// form, not with the page. Runs static/js/home.js against the fake DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { HOME_JS, TURNSTILE_DATA, TURNSTILE_SRC, createFakeDom, plain } from "./support/fake-dom.ts";
import type { FakeDom, FakeDomOptions } from "./support/fake-dom.ts";

const VALID = { name: "Ada Lovelace", email: "ada@example.com", message: "I would like an Android app." };
const TRIGGERS = ["focusin", "pointerenter", "touchstart"] as const;

const fillValid = (dom: FakeDom): void => {
  dom.fields.name.value = VALID.name;
  dom.fields.email.value = VALID.email;
  dom.fields.message.value = VALID.message;
};

// A page that has just loaded, with home.js run and a clock no test waits on.
const lazyPage = (options: FakeDomOptions = {}): FakeDom => {
  const dom = createFakeDom({ lazy: true, fakeTimers: true, ...options });
  dom.run();
  return dom;
};

test("Z0a: a lazy page starts with no response field and no script", async () => {
  const dom = createFakeDom({ lazy: true });
  assert.ok(!("cf-turnstile-response" in dom.form.elements));
  assert.deepEqual(dom.scripts, []);
});

test("Z0b: the fake clock runs a timer when it comes due and not before", async () => {
  const dom = createFakeDom({ fakeTimers: true });
  const setTimer = dom.context.setTimeout as (callback: () => void, ms: number) => number;
  const clearTimer = dom.context.clearTimeout as (id: number) => void;
  const ran: string[] = [];
  setTimer(() => ran.push("late"), 200);
  setTimer(() => ran.push("early"), 100);
  clearTimer(setTimer(() => ran.push("cleared"), 50));
  await dom.advance(99);
  assert.deepEqual(ran, []);
  await dom.advance(1);
  assert.deepEqual(ran, ["early"]);
  await dom.advance(100);
  assert.deepEqual(ran, ["early", "late"]);
});

test("Z1: a fresh page loads nothing and watches the form from one screen away", async () => {
  const dom = lazyPage();
  assert.deepEqual(dom.scripts, []);
  assert.equal(dom.observers.length, 1);
  assert.equal(dom.observers[0].options.rootMargin, "100% 0px");
  assert.equal(dom.observers[0].targets.length, 1);
  assert.equal(dom.observers[0].targets[0], dom.form);
});

test("Z2: nearing the form adds the script once and stops watching", async () => {
  const dom = lazyPage();
  dom.scrollNearForm();
  assert.equal(dom.scripts.length, 1);
  assert.equal(dom.scripts[0].src, TURNSTILE_SRC);
  assert.equal(dom.scripts[0].async, true);
  assert.equal(dom.observers[0].disconnected, true);
});

for (const type of TRIGGERS) {
  test(`Z3: ${type} on the form adds the script`, async () => {
    const dom = lazyPage();
    dom.fire(type);
    assert.equal(dom.scripts.length, 1);
    assert.equal(dom.scripts[0].src, TURNSTILE_SRC);
  });
}

test("Z4: without IntersectionObserver the script is added at once", async () => {
  const dom = lazyPage({ intersectionObserver: false });
  assert.equal(dom.observers.length, 0);
  assert.equal(dom.scripts.length, 1);
});

test("Z5: every trigger twice and a submit still add one script", async () => {
  const dom = lazyPage();
  for (const type of [...TRIGGERS, ...TRIGGERS]) dom.fire(type);
  dom.scrollNearForm();
  dom.scrollNearForm();
  fillValid(dom);
  const pending = dom.submitForm();
  assert.equal(dom.scripts.length, 1);
  assert.equal(dom.scriptsAppended, 1);
  dom.finishScriptLoad();
  dom.solveTurnstile();
  await pending;
  assert.equal(dom.scriptsAppended, 1);
});

test("Z6: the loaded script renders the widget once, from the element's data attributes", async () => {
  const dom = lazyPage();
  dom.fire("focusin");
  assert.equal(dom.turnstileRenders.length, 0);
  dom.finishScriptLoad();
  assert.equal(dom.turnstileRenders.length, 1);
  const [{ container, options }] = dom.turnstileRenders;
  assert.equal(container, "#cf-turnstile");
  assert.deepEqual(Object.keys(options).sort(), ["action", "appearance", "callback", "sitekey", "size"]);
  assert.equal(typeof options.callback, "function");
  assert.deepEqual(plain(options), TURNSTILE_DATA);
  for (const type of TRIGGERS) dom.fire(type);
  dom.scrollNearForm();
  assert.equal(dom.turnstileRenders.length, 1);
  assert.equal(dom.scriptsAppended, 1);
});

// After a failed load: no tag is left, and the next trigger starts a clean attempt.
const assertRetryRenders = (dom: FakeDom): void => {
  assert.deepEqual(dom.scripts, []);
  assert.equal(dom.turnstileRenders.length, 0);
  delete dom.context.window.turnstile;
  dom.fire("focusin");
  assert.equal(dom.scriptsAppended, 2);
  assert.equal(dom.scripts.length, 1);
  dom.finishScriptLoad();
  assert.equal(dom.turnstileRenders.length, 1);
};

test("Z7: a script that fails to load is removed and the next trigger tries again", async () => {
  const dom = lazyPage();
  dom.fire("focusin");
  assert.doesNotThrow(() => dom.failScriptLoad());
  assertRetryRenders(dom);
});

const BROKEN_SCRIPTS: ReadonlyArray<[string, Record<string, unknown>]> = [
  ["defines no render", {}],
  [
    "defines a render that throws",
    {
      render: () => {
        throw new Error("TurnstileError");
      },
    },
  ],
];

for (const [label, turnstile] of BROKEN_SCRIPTS) {
  test(`Z8: a script that ${label} counts as a failed load`, async () => {
    const dom = createFakeDom({ lazy: true, fakeTimers: true });
    dom.context.window.turnstile = turnstile;
    assert.doesNotThrow(() => dom.run());
    assert.doesNotThrow(() => dom.fire("focusin"));
    assert.doesNotThrow(() => dom.finishScriptLoad());
    assertRetryRenders(dom);
  });
}

test("Z9: the page has the widget's container but not Turnstile's script", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  // Inline scripts have no src and load nothing.
  const sources = [...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map(([, src]) => src);
  const hosts = new Set(sources.map((src) => new URL(src, "https://burrowsapps.com/").host));
  assert.deepEqual([...hosts].sort(), ["burrowsapps.com", "www.googletagmanager.com"]);
  const form = html.match(/<form id="contact-form"[\s\S]*?<\/form>/)?.[0] ?? "";
  const widget = form.match(/<div id="cf-turnstile"[^>]*>/)?.[0];
  assert.ok(widget, "the widget's container is not inside #contact-form");
  // Turnstile renders by itself into an element with its class.
  assert.doesNotMatch(widget, /\sclass=/);
  assert.match(widget, /\sdata-size="flexible"/);
  assert.equal(HOME_JS.split(TURNSTILE_SRC).length - 1, 1);
});

test("Z10: registering the WebMCP tool does not add the script", async () => {
  const tools: unknown[] = [];
  const dom = lazyPage({ documentModelContext: { registerTool: (tool: unknown) => void tools.push(tool) } });
  assert.equal(tools.length, 1);
  assert.deepEqual(dom.scripts, []);
});

type Tool = { execute: (input: unknown) => Promise<{ status: string; message: string }> };

const lazyTool = (): { dom: FakeDom; tool: Tool } => {
  const tools: Tool[] = [];
  const dom = lazyPage({ documentModelContext: { registerTool: (tool: Tool) => void tools.push(tool) } });
  return { dom, tool: tools[0] };
};

// Filling the fields from script fires none of the form's events, so the call
// itself has to start the load, or a retry would fail the same way forever.
test("a tool call on a page that has just loaded starts the check, so a later call sends", async () => {
  const { dom, tool } = lazyTool();
  const first = tool.execute({ ...VALID });
  assert.equal(dom.scriptsAppended, 1);
  dom.finishScriptLoad();
  await dom.advance(15000);
  assert.deepEqual(plain(await first), {
    status: "failed",
    message: "The security check on the page has not finished. Wait a few seconds, then try again.",
  });
  assert.equal(dom.fetchCalls.length, 0);
  dom.solveTurnstile();
  assert.equal((await tool.execute({ ...VALID })).status, "sent");
  assert.equal(dom.fetchCalls.length, 1);
  assert.equal(dom.scriptsAppended, 1);
});

test("a report that the form is still far away loads nothing and keeps watching", async () => {
  const dom = lazyPage();
  dom.reportIntersection(false);
  assert.deepEqual(dom.scripts, []);
  assert.equal(dom.observers[0].disconnected, false);
  dom.reportIntersection(true);
  assert.equal(dom.scripts.length, 1);
  assert.equal(dom.observers[0].disconnected, true);
});

const SIZES: ReadonlyArray<[number, string]> = [
  [274, "compact"],
  [299, "compact"],
  [300, "flexible"],
  [600, "flexible"],
  // Not laid out, so the width says nothing.
  [0, "flexible"],
];

for (const [width, size] of SIZES) {
  test(`a container ${width}px wide gets the ${size} widget`, async () => {
    const dom = lazyPage();
    dom.turnstileContainer.clientWidth = width;
    dom.fire("focusin");
    dom.finishScriptLoad();
    assert.deepEqual(plain(dom.turnstileRenders[0].options), { ...TURNSTILE_DATA, size });
  });
}
