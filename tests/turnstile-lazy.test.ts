// Turnstile's script is loaded when the visitor nears or touches the contact
// form, not with the page. Runs static/js/home.js against the fake DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeDom } from "./support/fake-dom.ts";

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
