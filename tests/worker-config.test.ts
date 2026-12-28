import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { PAGES, REDIRECTS } from "../workers/agent-readiness/handler.ts";
import { OWNED_EXACT } from "../workers/agent-readiness/router.ts";
import { resolveSiteUrl } from "./support/site-map.ts";
import { globMatches, publishedFile, publishedPaths, runsWorkerFirst, site, workerFirstPatterns } from "./support/static-site.ts";

const REPO = new URL("../", import.meta.url);
const SITE_CONFIG = new URL("wrangler.jsonc", REPO);
const CONTACT_CONFIG = new URL("workers/contact/wrangler.jsonc", REPO);
const HTTP_SOURCE = new URL("workers/agent-readiness/http.ts", REPO);
const ALLOWED_RELS = ["alternate", "api-catalog", "service-desc", "service-doc", "describedby", "privacy-policy", "terms-of-service"];

// Everything but the files that are not HTML pages. The two folders hold no
// page; every other file is named, so that a path with no file next to it still
// runs the Worker.
const FILE_FOLDERS = [".well-known/", "static/"];
const isPage = (file: string): boolean => file.endsWith(".html");
const RUN_WORKER_FIRST = [
  "/*",
  ...FILE_FOLDERS.map((folder) => `!/${folder}*`),
  ...publishedPaths().filter((file) => !isPage(file) && !FILE_FOLDERS.some((folder) => file.startsWith(folder))).map((file) => `!/${file}`),
];

// The route that attaches the site Worker to the zone. It is kept in the
// Cloudflare dashboard, not in wrangler.jsonc, so no deploy can change it.
const SITE_ROUTE = "burrowsapps.com/*";

type Config = {
  name?: string;
  main: string;
  route?: unknown;
  routes?: { pattern: string }[];
  workers_dev?: boolean;
  preview_urls?: boolean;
  assets?: Record<string, unknown>;
  send_email?: unknown;
  ratelimits?: { name: string; namespace_id: string; simple: { limit: number; period: number } }[];
};

// Both configs use whole-line comments only, so dropping those lines leaves
// plain JSON. "//" inside URL strings is never at the start of a line.
const withoutComments = async (config: URL): Promise<string> =>
  (await readFile(config, "utf8")).split("\n").filter((line) => !/^\s*\/\//.test(line)).join("\n");

const readConfig = async (config: URL): Promise<Config> => JSON.parse(await withoutComments(config));

const patternsOf = async (config: URL): Promise<string[]> => ((await readConfig(config)).routes ?? []).map((r) => r.pattern);

const repoFile = (path: string): URL => new URL(`.${path}`, REPO);

// The binding names declared in the Env type, by declared type.
const envBindings = async (): Promise<string[]> => {
  const source = await readFile(HTTP_SOURCE, "utf8");
  const block = source.match(/export type Env = \{([^}]*)\}/);
  assert.ok(block, "Env type not found in http.ts");
  return [...block[1].matchAll(/(\w+)\?:\s*RateLimiter;/g)].map(([, name]) => name);
};

test("the site config declares no route: the dashboard keeps the Worker's route", async () => {
  const config = await readConfig(SITE_CONFIG);
  assert.equal(config.routes, undefined);
  assert.equal(config.route, undefined);
});

test("the site Worker is named burrowsapps-com", async () => {
  assert.equal((await readConfig(SITE_CONFIG)).name, "burrowsapps-com");
});

test("the site has no workers.dev copy and no preview URLs", async () => {
  const config = await readConfig(SITE_CONFIG);
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
});

test("the assets settings are exactly the ones the Worker and the tests depend on", async () => {
  assert.deepEqual((await readConfig(SITE_CONFIG)).assets, {
    directory: ".",
    binding: "ASSETS",
    html_handling: "auto-trailing-slash",
    not_found_handling: "404-page",
    run_worker_first: RUN_WORKER_FIRST,
  });
});

// Wrangler refuses a run_worker_first list in which a glob entry makes another
// entry redundant ("rule '/api/v1/*' makes it redundant"), and more than 100
// entries.
test("no run_worker_first entry is covered by another of its kind, and the list is short enough", async () => {
  const patterns = workerFirstPatterns();
  assert.ok(patterns.length <= 100, `${patterns.length} entries`);
  assert.equal(new Set(patterns).size, patterns.length, "duplicate entries");
  const excluded = patterns.filter((pattern) => pattern.startsWith("!")).map((pattern) => pattern.slice(1));
  const included = patterns.filter((pattern) => !pattern.startsWith("!"));
  for (const kind of [included, excluded]) {
    for (const glob of kind.filter((pattern) => pattern.includes("*"))) {
      for (const entry of kind.filter((pattern) => pattern !== glob)) assert.ok(!globMatches(glob, entry), `${glob} makes ${entry} redundant`);
    }
  }
});

test("no folder kept from the Worker holds a page", async () => {
  for (const folder of FILE_FOLDERS) assert.deepEqual(publishedPaths().filter((file) => file.startsWith(folder) && isPage(file)), [], folder);
});

test("every page the Worker decorates and every path it owns or redirects runs the Worker first", async () => {
  for (const path of [...Object.keys(PAGES), ...Object.keys(REDIRECTS), ...OWNED_EXACT]) assert.ok(runsWorkerFirst(path), `${path} does not run the Worker`);
});

test("a path with no file runs the Worker, next to a page or a file as well", async () => {
  for (const path of ["/no-such-page", "/no-such-page.html", "/no-such-page.md", "/README.md", "/services/", "/services/x.html", "/services/x.md", "/404", "/404.html", "/api/v1/x.md", "/api/v1x", "/mcp/", "/robots.txt/", "/index.md/"]) {
    assert.ok(runsWorkerFirst(path), path);
  }
});

test("every page's asset path is served from an HTML file", async () => {
  for (const [path, page] of Object.entries(PAGES)) {
    const file = publishedFile(page.asset);
    assert.ok(file, `${path}: ${page.asset} is not a published file`);
    assert.ok(file.pathname.endsWith(".html"), `${path}: ${page.asset} is ${file.pathname}`);
  }
});

test("a published file runs the Worker first exactly when it is an HTML page", async () => {
  const files = publishedPaths();
  assert.ok(files.includes("static/css/home.css") && files.includes("404.html"), "no published files found");
  for (const file of files) assert.equal(runsWorkerFirst(`/${file}`), isPage(file), `/${file}`);
});

// The list decides, not Sec-Fetch-Mode: a missing path outside the list would
// get the asset router's 404 page, with no nonce, from every kind of client.
test("a missing file in a folder kept from the Worker is the plain 404 page", async () => {
  for (const path of ["/static/no-such.css", "/.well-known/no-such"]) {
    const response = await site(new Request(`https://burrowsapps.com${path}`));
    assert.equal(response.status, 404, path);
    assert.ok(!(response.headers.get("Content-Security-Policy") ?? "").includes("nonce-"), path);
  }
});

test("Env declares the ASSETS binding the config names", async () => {
  const source = await readFile(HTTP_SOURCE, "utf8");
  const block = source.match(/export type Env = \{([^}]*)\}/);
  assert.ok(block, "Env type not found in http.ts");
  assert.match(block[1], /^\s*ASSETS: AssetFetcher;$/m);
  assert.equal((await readConfig(SITE_CONFIG)).assets?.binding, "ASSETS");
});

test("the old Worker config is gone", async () => {
  assert.ok(!existsSync(new URL("workers/agent-readiness/wrangler.jsonc", REPO)));
});

test("the contact Worker's apex route is more specific than the site route", async () => {
  const contact = await patternsOf(CONTACT_CONFIG);
  const apex = contact.filter((pattern) => !pattern.startsWith("www."));
  assert.ok(apex.length > 0);
  for (const pattern of apex) assert.ok(pattern.length > SITE_ROUTE.length, `${pattern} must be longer than ${SITE_ROUTE}`);
});

test("the contact Worker keeps its two routes", async () => {
  assert.deepEqual(await patternsOf(CONTACT_CONFIG), [
    "burrowsapps.com/api/contact*",
    "www.burrowsapps.com/api/contact*",
  ]);
});

test("every markdown file in PAGES exists in the repo", async () => {
  for (const page of Object.values(PAGES)) {
    assert.ok(existsSync(repoFile(page.markdown)), `${page.markdown} does not exist`);
  }
});

test("every link target in PAGES is a file in the repo or a Worker path", async () => {
  for (const page of Object.values(PAGES)) {
    for (const link of page.links) assert.notEqual(resolveSiteUrl(link.href), null, `${link.href} does not resolve`);
  }
});

test("only registered link relations are used", async () => {
  for (const page of Object.values(PAGES)) {
    for (const link of page.links) assert.ok(ALLOWED_RELS.includes(link.rel), `rel ${link.rel} is not allowed`);
  }
});

test("the config's rate limiters are exactly the limiter names in Env", async () => {
  const config = await readConfig(SITE_CONFIG);
  const names = (config.ratelimits ?? []).map((binding) => binding.name).sort();
  assert.deepEqual(names, (await envBindings()).sort());
  assert.deepEqual(names, ["PUBLIC_LIMITER"]);
});

test("the Worker cannot send email", async () => {
  assert.equal((await readConfig(SITE_CONFIG)).send_email, undefined);
});

test("the rate limiter namespaces do not collide with the contact Worker's", async () => {
  const site = ((await readConfig(SITE_CONFIG)).ratelimits ?? []).map((limiter) => limiter.namespace_id);
  const contact = ((await readConfig(CONTACT_CONFIG)).ratelimits ?? []).map((limiter) => limiter.namespace_id);
  assert.equal(new Set(site).size, site.length);
  for (const id of site) assert.ok(!contact.includes(id), `namespace ${id} is also the contact Worker's`);
});

test("the config declares no storage and no variables", async () => {
  const config = await withoutComments(SITE_CONFIG);
  for (const key of ["kv_namespaces", "durable_objects", "d1_databases", "vars"]) {
    assert.ok(!new RegExp(`"${key}"\\s*:`).test(config), `config declares ${key}`);
  }
});

test("the config's main file exists next to it", async () => {
  const { main } = await readConfig(SITE_CONFIG);
  assert.ok(existsSync(new URL(main, SITE_CONFIG)), `${main} does not exist`);
});
