// Turnstile's script is loaded when the visitor nears or touches the contact
// form, not with the page. Runs static/js/home.js against the fake DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { HOME_JS, TURNSTILE_DATA, TURNSTILE_SRC, TURNSTILE_TOKEN, createFakeDom, plain } from "./support/fake-dom.ts";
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

// Waits for a send to end. Moving the clock past the send's own limit first means
// a send that is never woken ends in a refusal and a failed assertion, not a hang.
const ended = async <T>(dom: FakeDom, send: Promise<T>): Promise<T> => {
  await dom.advance(15000);
  return send;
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
  await ended(dom, pending);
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

// A send with no token yet loads the check and waits for it.
const tokensSent = (dom: FakeDom): string[] =>
  dom.fetchCalls.map(({ init }) => JSON.parse(init.body)["cf-turnstile-response"]);

const assertWaiting = (dom: FakeDom): void => {
  assert.equal(dom.submit.disabled, true);
  assert.equal(dom.submit.textContent, "Sending…");
  assert.equal(dom.status.className, "form-status");
  assert.equal(dom.status.innerHTML, "Running a quick security check. If a checkbox appears above the button, complete it.");
  assert.equal(dom.fetchCalls.length, 0);
};

const assertRefused = (dom: FakeDom, message: string): void => {
  assert.equal(dom.fetchCalls.length, 0);
  assert.equal(dom.status.className, "form-status error");
  assert.ok(dom.status.innerHTML.includes(message), dom.status.innerHTML);
  assert.equal(dom.submit.disabled, false);
  assert.equal(dom.submit.textContent, "Send message");
  assert.equal(dom.form.resets, 0, "the visitor's message was cleared");
};

test("Z11: a submit with no token loads the check, waits for it, then posts", async () => {
  const dom = lazyPage();
  fillValid(dom);
  const pending = dom.submitForm();
  assertWaiting(dom);
  assert.equal(dom.scripts.length, 1);
  dom.finishScriptLoad();
  dom.solveTurnstile();
  await ended(dom, pending);
  assert.deepEqual(tokensSent(dom), [TURNSTILE_TOKEN]);
  assert.equal(dom.status.className, "form-status ok");
  assert.equal(dom.submit.disabled, false);
});

test("Z12: the tool waits for the check too, then sends", async () => {
  const { dom, tool } = lazyTool();
  const pending = tool.execute({ ...VALID });
  assertWaiting(dom);
  dom.finishScriptLoad();
  dom.solveTurnstile();
  assert.equal((await ended(dom, pending)).status, "sent");
  assert.deepEqual(tokensSent(dom), [TURNSTILE_TOKEN]);
});

test("Z13: a waiting send uses the token the callback passed, whatever the field holds", async () => {
  const dom = lazyPage();
  fillValid(dom);
  const pending = dom.submitForm();
  dom.finishScriptLoad();
  dom.solveTurnstile("from-the-callback", { fillField: false });
  await ended(dom, pending);
  assert.deepEqual(tokensSent(dom), ["from-the-callback"]);
});

test("Z13: a waiting send uses a token already in the field once the widget has rendered", async () => {
  const dom = lazyPage();
  fillValid(dom);
  const pending = dom.submitForm();
  dom.turnstileField.value = "from-the-field";
  dom.finishScriptLoad();
  await ended(dom, pending);
  assert.deepEqual(tokensSent(dom), ["from-the-field"]);
});

test("Z14: a submit whose check cannot load says so at once, and a later submit works", async () => {
  const dom = lazyPage();
  fillValid(dom);
  const refused = dom.submitForm();
  dom.failScriptLoad();
  await ended(dom, refused);
  assertRefused(dom, "security check could not load");
  assert.ok(dom.status.innerHTML.includes("mailto:contact@burrowsapps.com"));
  const retried = dom.submitForm();
  dom.finishScriptLoad();
  dom.solveTurnstile();
  await ended(dom, retried);
  assert.deepEqual(tokensSent(dom), [TURNSTILE_TOKEN]);
});

test("Z14: the tool reports that the check could not load", async () => {
  const { dom, tool } = lazyTool();
  const pending = tool.execute({ ...VALID });
  dom.failScriptLoad();
  assert.deepEqual(plain(await ended(dom, pending)), {
    status: "failed",
    message: "The security check on the page could not load. Email contact@burrowsapps.com instead.",
  });
  assertRefused(dom, "security check could not load");
});

test("Z15: a submit gives up on an unfinished check after 15 seconds, and a later submit works", async () => {
  const dom = lazyPage();
  fillValid(dom);
  const refused = dom.submitForm();
  dom.finishScriptLoad();
  await dom.advance(14999);
  assertWaiting(dom);
  await dom.advance(1);
  assertRefused(dom, "has not finished");
  await ended(dom, refused);
  dom.solveTurnstile();
  await dom.submitForm();
  assert.deepEqual(tokensSent(dom), [TURNSTILE_TOKEN]);
});

test("Z16: the tool reports an unfinished check after 15 seconds", async () => {
  const { dom, tool } = lazyTool();
  const pending = tool.execute({ ...VALID });
  dom.finishScriptLoad();
  await dom.advance(14999);
  assertWaiting(dom);
  await dom.advance(1);
  assertRefused(dom, "has not finished");
  assert.deepEqual(plain(await ended(dom, pending)), {
    status: "failed",
    message: "The security check on the page has not finished. Wait a few seconds, then try again.",
  });
});

test("Z17: while a send waits, a second submit and a tool call send nothing more", async () => {
  const { dom, tool } = lazyTool();
  fillValid(dom);
  const first = dom.submitForm();
  const second = dom.submitForm();
  const agent = tool.execute({ name: "Agent", email: "agent@example.com", message: "Hi" });
  assert.equal(dom.fields.name.value, VALID.name);
  assert.equal(dom.scriptsAppended, 1);
  dom.finishScriptLoad();
  dom.solveTurnstile();
  await ended(dom, Promise.all([first, second]));
  assert.equal((await agent).status, "busy");
  assert.deepEqual(tokensSent(dom), [TURNSTILE_TOKEN]);
});

// What a send posts is fixed when it starts, not when the check finishes.
const postedFields = (dom: FakeDom): Record<string, string> => {
  assert.equal(dom.fetchCalls.length, 1);
  const { name, email, message, company } = JSON.parse(dom.fetchCalls[0].init.body);
  return { name, email, message, company };
};

const typeDuringWait = (dom: FakeDom): void => {
  dom.fields.name.value = "Someone Else";
  dom.fields.email.value = "else@example.com";
  dom.fields.message.value = "Other text";
  dom.fields.company.value = "Acme";
};

test("edits made while a submit waits are not sent", async () => {
  const dom = lazyPage();
  fillValid(dom);
  const pending = dom.submitForm();
  assertWaiting(dom);
  typeDuringWait(dom);
  dom.finishScriptLoad();
  dom.solveTurnstile();
  await ended(dom, pending);
  assert.deepEqual(postedFields(dom), { ...VALID, company: "" });
});

test("edits made while a tool call waits are not sent in place of its input", async () => {
  const { dom, tool } = lazyTool();
  const pending = tool.execute({ ...VALID });
  assertWaiting(dom);
  typeDuringWait(dom);
  dom.finishScriptLoad();
  dom.solveTurnstile();
  assert.equal((await ended(dom, pending)).status, "sent");
  assert.deepEqual(postedFields(dom), { ...VALID, company: "" });
});

test("clearing a field while a submit waits still sends the confirmed message", async () => {
  const dom = lazyPage();
  fillValid(dom);
  const pending = dom.submitForm();
  assertWaiting(dom);
  dom.fields.message.value = "";
  dom.finishScriptLoad();
  dom.solveTurnstile();
  await ended(dom, pending);
  assert.deepEqual(postedFields(dom), { ...VALID, company: "" });
  assert.equal(dom.status.className, "form-status ok");
});

// The three ways a wait ends, and what each leaves in the status line.
const WAIT_ENDS: ReadonlyArray<[string, (dom: FakeDom) => Promise<void>, RegExp]> = [
  [
    "the token arrives",
    async (dom) => {
      dom.finishScriptLoad();
      dom.solveTurnstile();
    },
    /^$/,
  ],
  [
    "the time runs out",
    async (dom) => {
      dom.finishScriptLoad();
      await dom.advance(15000);
    },
    /^The security check has not finished\./,
  ],
  ["the script fails to load", async (dom) => dom.failScriptLoad(), /^The security check could not load,/],
];

for (const [label, endWait, status] of WAIT_ENDS) {
  test(`the waiting status is gone once ${label}`, async () => {
    const dom = lazyPage();
    fillValid(dom);
    // Holds the POST, so the status is seen before the result replaces it.
    let release!: () => void;
    dom.fetchGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = dom.submitForm();
    assertWaiting(dom);
    await endWait(dom);
    await dom.advance(0);
    try {
      assert.match(dom.status.innerHTML, status);
    } finally {
      release();
    }
    await ended(dom, pending);
  });

  test(`no timer and no waiter is left once ${label}, and the next send works`, async () => {
    const dom = createFakeDom({ lazy: true, fakeTimers: true });
    // home.js keeps its waiting sends in a Set; this one can be looked into.
    const sets: Set<unknown>[] = [];
    dom.context.Set = class extends Set<unknown> {
      constructor() {
        super();
        sets.push(this);
      }
    };
    dom.run();
    const waiters = (): number => sets.reduce((total, { size }) => total + size, 0);
    fillValid(dom);
    const pending = dom.submitForm();
    assert.equal(dom.pendingTimers(), 1);
    assert.equal(waiters(), 1);
    await endWait(dom);
    await dom.advance(0);
    assert.equal(dom.pendingTimers(), 0);
    assert.equal(waiters(), 0);
    await ended(dom, pending);

    const before = dom.fetchCalls.length;
    fillValid(dom);
    const next = dom.submitForm();
    // After a failed load this send has asked for the script again.
    if (dom.turnstileRenders.length === 0) dom.finishScriptLoad();
    dom.solveTurnstile("next-token");
    await ended(dom, next);
    assert.equal(dom.fetchCalls.length, before + 1);
    assert.equal(dom.status.className, "form-status ok");
    assert.equal(dom.pendingTimers(), 0);
    assert.equal(waiters(), 0);
  });
}

test("Z18: with a token already there, the POST goes out in the same tick", async () => {
  const dom = createFakeDom();
  dom.run();
  fillValid(dom);
  const pending = dom.submitForm();
  assert.equal(dom.fetchCalls.length, 1);
  assert.deepEqual(dom.scripts, []);
  await pending;
});
