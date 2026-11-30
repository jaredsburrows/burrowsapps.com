// static/js/year.js, run as the browser runs it against a minimal document and
// a clock the test sets. The script moves the footer year forward and never
// backward, and does nothing on a page without the element.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const YEAR_JS_URL = new URL("../static/js/year.js", import.meta.url);

type Run = { element: { textContent: string } | null; lookups: string[]; writes: string[] };

// Runs year.js once. `written` is the text in #year, or null for a page that
// has no such element; `clock` is the year the device reports.
async function run(written: string | null, clock: number): Promise<Run> {
  const source = await readFile(YEAR_JS_URL, "utf8");
  // Records every assignment, so "changes nothing" means "writes nothing",
  // even when the value written would be the same.
  const writes: string[] = [];
  let text = written ?? "";
  const element =
    written === null
      ? null
      : {
          get textContent(): string {
            return text;
          },
          set textContent(value: string) {
            writes.push(value);
            text = value;
          },
        };
  const lookups: string[] = [];
  const document = {
    getElementById(id: string) {
      lookups.push(id);
      return id === "year" ? element : null;
    },
  };
  class FakeDate {
    getFullYear(): number {
      return clock;
    }
  }
  runInNewContext(source, { document, Date: FakeDate, String, Number });
  return { element, lookups, writes };
}

test("Y1: a later clock moves the year forward, as a string", async () => {
  const { element } = await run("2026", 2031);
  assert.equal(element?.textContent, "2031");
  assert.equal(typeof element?.textContent, "string");
});

test("Y2: the same year changes nothing", async () => {
  const { element, writes } = await run("2026", 2026);
  assert.equal(element?.textContent, "2026");
  assert.deepEqual(writes, []);
});

test("Y3: an earlier clock never moves the year backward", async () => {
  const { element, writes } = await run("2026", 1970);
  assert.equal(element?.textContent, "2026");
  assert.deepEqual(writes, []);
});

test("Y4: text that is not a year is replaced with the current year", async () => {
  for (const written of ["", "year"]) {
    const { element } = await run(written, 2027);
    assert.equal(element?.textContent, "2027", `written ${JSON.stringify(written)}`);
  }
});

test("Y5: a page with no #year element is left alone and does not throw", async () => {
  const { lookups } = await run(null, 2031);
  assert.deepEqual(lookups, ["year"]);
});

test("Y6: the script touches nothing but the text of #year", async () => {
  const source = await readFile(YEAR_JS_URL, "utf8");
  for (const banned of ["innerHTML", "document.write", "fetch(", "XMLHttpRequest", "eval(", "cookie", "localStorage"]) {
    assert.ok(!source.includes(banned), `year.js uses ${banned}`);
  }
});
