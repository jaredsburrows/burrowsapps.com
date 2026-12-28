// The cookies Google Analytics sets are sent over HTTPS only and never on
// cross-site subrequests. gtag.js takes both as the text it appends to each
// cookie, so a typo here is silent: these tests read that text as a browser would.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { HTML_PAGES } from "./support/pages.ts";

const read = async (path: string): Promise<string> => readFile(new URL(`../${path}`, import.meta.url), "utf8");

// Runs the page's inline setup and returns the calls it queued for gtag.js.
const queued = async (page: string): Promise<unknown[][]> => {
  const setup = /<script>([^<]*\bgtag\([^<]*)<\/script>/.exec(await read(page))?.[1];
  assert.ok(setup, `${page} has no inline gtag.js setup`);
  // In a browser, window's properties are the script's globals.
  const window: { window?: unknown; dataLayer?: ArrayLike<unknown>[] } = {};
  window.window = window;
  runInNewContext(setup, window);
  return Array.from(window.dataLayer ?? [], (call) => Array.from(call));
};

for (const page of HTML_PAGES) {
  test(`GC1: ${page} configures Analytics once, with Secure, SameSite=Lax cookies`, async () => {
    const calls = await queued(page);
    assert.deepEqual(calls.map(([command]) => command), ["js", "config"]);
    const [, id, settings] = calls[1] as [string, string, { cookie_flags?: string } | undefined];
    assert.equal(id, "G-D66SZ7FMWX");
    assert.deepEqual(settings?.cookie_flags?.split(";").sort(), ["SameSite=Lax", "Secure"]);
  });
}

test("GC2: the setup is the same on every page, so one CSP hash covers them all", async () => {
  const setups = await Promise.all(HTML_PAGES.map(async (page) => /<script>[^<]*\bgtag\([^<]*<\/script>/.exec(await read(page))?.[0]));
  assert.equal(new Set(setups).size, 1);
});
