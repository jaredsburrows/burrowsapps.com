// A form posted before home.js ran: the contact Worker answers with a redirect
// to /?sent=1#contact or /?error=1#contact, and home.js says how it went.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFakeDom, plain } from "./support/fake-dom.ts";
import type { FakeDom } from "./support/fake-dom.ts";

const HOME = "https://burrowsapps.com/";
const pageAt = (address: string): FakeDom => {
  const dom = createFakeDom({ url: new URL(address, HOME).href });
  dom.run();
  return dom;
};

// The statuses a send from the page itself shows.
const statusOfSend = async (fetchBehavior: "ok" | "not-ok"): Promise<string> => {
  const dom = createFakeDom();
  dom.run();
  Object.assign(dom.fields.name, { value: "Ada" });
  Object.assign(dom.fields.email, { value: "ada@example.com" });
  Object.assign(dom.fields.message, { value: "Hello" });
  dom.fetchBehavior = fetchBehavior;
  await dom.submitForm();
  return dom.status.innerHTML;
};

for (const [query, kind, behavior] of [["sent=1", "ok", "ok"], ["error=1", "error", "not-ok"]] as const) {
  test(`/?${query} shows the same status as a send from the page, in view, and leaves the address bar`, async () => {
    const dom = pageAt(`/?${query}#contact`);
    assert.equal(dom.status.className, `form-status ${kind}`);
    assert.equal(dom.status.innerHTML, await statusOfSend(behavior));
    assert.equal(dom.url, `${HOME}#contact`);
    assert.deepEqual(dom.status.scrolls, [], "scrolled before the browser's own scroll to #contact");
    dom.finishPageLoad();
    assert.deepEqual(plain(dom.status.scrolls), [{ block: "center" }]);
    assert.equal(dom.fetchCalls.length, 0);
    assert.equal(dom.form.submitListeners.length, 1, "the form no longer works");
  });
}

test("the rest of the query stays", () => {
  assert.equal(pageAt("/?utm_source=x&error=1&ref=y#contact").url, `${HOME}?utm_source=x&ref=y#contact`);
});

test("an address with both reports the error and drops both", () => {
  const dom = pageAt("/?sent=1&error=1#contact");
  assert.equal(dom.status.className, "form-status error");
  assert.equal(dom.url, `${HOME}#contact`);
});

for (const address of [
  "/",
  "/#contact",
  "/?utm_source=x",
  "/?sent=0",
  "/?sent",
  "/?error=%3Cimg%20src%3Dx%3E#contact",
  "/?ssent=1",
  "/#sent=1",
]) {
  test(`${address} shows nothing and is left alone`, () => {
    const dom = pageAt(address);
    assert.equal(dom.status.innerHTML, "");
    assert.equal(dom.url, new URL(address, HOME).href);
    dom.finishPageLoad();
    assert.deepEqual(dom.status.scrolls, []);
  });
}
