// The human submit path trims the contact form's fields before checking them,
// so a field of only spaces is an empty field and nothing is posted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeDom } from "./support/fake-dom.ts";
import type { FakeDom } from "./support/fake-dom.ts";

const VALID = { name: "Ada Lovelace", email: "ada@example.com", message: "I would like an Android app." };

type Values = { name: string; email: string; message: string };

const pageWith = (values: Partial<Values>): FakeDom => {
  const dom = createFakeDom();
  dom.run();
  Object.assign(dom.fields.name, { value: values.name ?? VALID.name });
  Object.assign(dom.fields.email, { value: values.email ?? VALID.email });
  Object.assign(dom.fields.message, { value: values.message ?? VALID.message });
  return dom;
};

const assertNothingSent = (dom: FakeDom): void => {
  assert.equal(dom.fetchCalls.length, 0);
  assert.equal(dom.status.innerHTML, "");
  assert.equal(dom.submit.disabled, false);
  assert.equal(dom.submit.textContent, "Send message");
};

test("W1: a name of only spaces is reported as missing and nothing is posted", async () => {
  const dom = pageWith({ name: "   " });
  await dom.submitForm();
  assertNothingSent(dom);
  assert.equal(dom.errors["cf-name-error"].textContent, "Please enter your name.");
  assert.equal(dom.fields.name.invalid, true);
  assert.equal(dom.fields.name.attributes["aria-invalid"], "true");
  assert.equal(dom.fields.name.focused, 1);
});

test("W2: a message of only spaces, tabs, and newlines is reported as missing", async () => {
  const dom = pageWith({ message: " \n\t " });
  await dom.submitForm();
  assertNothingSent(dom);
  assert.equal(dom.errors["cf-message-error"].textContent, "Please enter a message.");
  assert.equal(dom.fields.message.focused, 1);
});

test("W3: with both blank, both are reported and the focus goes to the name", async () => {
  const dom = pageWith({ name: "   ", message: " \n\t " });
  await dom.submitForm();
  assertNothingSent(dom);
  assert.equal(dom.errors["cf-name-error"].textContent, "Please enter your name.");
  assert.equal(dom.errors["cf-message-error"].textContent, "Please enter a message.");
  assert.equal(dom.errors["cf-email-error"].textContent, "");
  assert.equal(dom.fields.name.focused, 1);
  assert.equal(dom.fields.message.focused, 0);
});

test("W4: an email of only spaces is reported as missing, not as malformed", async () => {
  const dom = pageWith({ email: "  " });
  await dom.submitForm();
  assertNothingSent(dom);
  assert.equal(dom.errors["cf-email-error"].textContent, "Please enter your email address.");
});

test("W5: spaces around valid values are trimmed in the form and in the POST", async () => {
  const dom = pageWith({ name: `  ${VALID.name} `, email: ` ${VALID.email}\n`, message: `\n${VALID.message}\t ` });
  await dom.submitForm();
  assert.equal(dom.fetchCalls.length, 1);
  const { name, email, message } = JSON.parse(dom.fetchCalls[0].init.body);
  assert.deepEqual({ name, email, message }, VALID);
  assert.deepEqual(dom.fetchCalls[0].fields, VALID);
});

test("W6: a second submit while a send is in flight leaves the fields alone", async () => {
  const dom = pageWith({});
  let release!: () => void;
  dom.fetchGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = dom.submitForm();
  dom.fields.name.value = " x ";
  const second = dom.submitForm();
  try {
    assert.equal(dom.fields.name.value, " x ");
  } finally {
    release();
  }
  await Promise.all([first, second]);
  assert.equal(dom.fetchCalls.length, 1);
});
