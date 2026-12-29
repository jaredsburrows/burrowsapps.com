// security.txt (RFC 9116): the file at its well-known path, and the older
// top-level path redirecting to it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTACT } from "../workers/agent-readiness/facts.ts";
import { runsWorkerFirst, site } from "./support/static-site.ts";

const SITE = "https://burrowsapps.com";
const WELL_KNOWN = "/.well-known/security.txt";

const get = (path: string, init: RequestInit = {}): Promise<Response> => site(new Request(`${SITE}${path}`, init));

test("ST1: /security.txt is one 301 to the well-known file, for browsers and tools", async () => {
  for (const headers of [{ "Sec-Fetch-Mode": "navigate", Accept: "text/html" }, { Accept: "*/*" }]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await get("/security.txt", { method, headers });
      assert.equal(response.status, 301, method);
      assert.equal(response.headers.get("Location"), WELL_KNOWN, method);
    }
  }
  assert.equal((await get("/security.txt?x=1")).headers.get("Location"), `${WELL_KNOWN}?x=1`);
  assert.ok(runsWorkerFirst("/security.txt"), "a browser would get the 404 page");
});

test("ST2: the file itself is served as plain text without running the Worker", async () => {
  const response = await get(WELL_KNOWN);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type") ?? "", /^text\/plain/);
  assert.ok(!runsWorkerFirst(WELL_KNOWN));
});

test("ST3: the file names the company's own address, its own URL, and one valid expiry", async () => {
  const fields = (await (await get(WELL_KNOWN)).text()).trimEnd().split("\n").map((line) => line.split(/: (.*)/s).slice(0, 2));
  const values = (name: string): string[] => fields.filter(([field]) => field === name).map(([, value]) => value);
  assert.deepEqual(values("Contact"), [`mailto:${CONTACT.email}`]);
  assert.deepEqual(values("Canonical"), [`${SITE}${WELL_KNOWN}`]);
  assert.equal(values("Expires").length, 1);
  assert.ok(!Number.isNaN(Date.parse(values("Expires")[0])), "Expires is not a date");
});

test("ST4: only the exact path redirects, and other methods do not", async () => {
  for (const path of ["/security.txt/", "/Security.txt", "/security", "/x/security.txt"]) {
    assert.equal((await get(path)).status, 404, path);
  }
  assert.equal((await get("/security.txt", { method: "POST" })).headers.get("Location"), null);
});
