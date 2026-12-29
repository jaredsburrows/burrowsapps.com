// The OpenAPI document covers every endpoint that developers.md documents, the
// index at /api/v1 included.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { openapi } from "../workers/agent-readiness/api.ts";
import { OWNED_EXACT } from "../workers/agent-readiness/router.ts";
import { site } from "./support/static-site.ts";

type Schema = { required?: string[]; properties?: Record<string, Schema>; additionalProperties?: boolean };
type Operation = { operationId: string; responses: Record<string, { content: Record<string, { schema: { $ref: string } }> }> };
type Document = { servers: { url: string }[]; paths: Record<string, { get: Operation }>; components: { schemas: Record<string, Schema> } };

const document = openapi() as Document;
const developers = await readFile(new URL("../developers.md", import.meta.url), "utf8");

// The URL a client requests: the path appended to the server URL (OpenAPI 3.1,
// "Paths Object").
const urlOf = (path: string): string => `${document.servers[0].url}${path}`;
// "/api/v1/" and "/api/v1" are one endpoint to the Worker.
const endpoint = (pathname: string): string => pathname.replace(/\/$/, "");
const described = Object.keys(document.paths).map((path) => endpoint(new URL(urlOf(path)).pathname));

test("OI1: every row of the endpoint table in developers.md has an OpenAPI path, and the reverse", async () => {
  const rows = [...developers.matchAll(/^\| `GET (\/[^`]*)` \|/gm)].map(([, path]) => path);
  assert.ok(rows.includes("/api/v1") && rows.length >= 5, rows.join(" "));
  assert.deepEqual([...described].sort(), [...rows].sort());
});

test("OI2: every API path the Worker owns is described", async () => {
  const owned = new Set(OWNED_EXACT.filter((path) => path.startsWith("/api/v1")).map(endpoint));
  assert.deepEqual(new Set(described), owned);
});

test("OI3: every path key starts with a slash and every operationId is unique", async () => {
  for (const path of Object.keys(document.paths)) assert.match(path, /^\//);
  const ids = Object.values(document.paths).map(({ get }) => get.operationId);
  assert.equal(new Set(ids).size, ids.length);
});

test("OI4: each path is served with the media type its 200 response names", async () => {
  for (const [path, { get }] of Object.entries(document.paths)) {
    const response = await site(new Request(urlOf(path)));
    assert.equal(response.status, 200, path);
    assert.deepEqual(Object.keys(get.responses["200"].content), [response.headers.get("Content-Type")], path);
  }
});

test("OI5: the index schema names exactly the fields the index has, with and without the trailing slash", async () => {
  const { schema } = document.paths["/"].get.responses["200"].content["application/json"];
  const index = document.components.schemas[schema.$ref.slice("#/components/schemas/".length)];
  const bodies = await Promise.all([urlOf("/"), urlOf("")].map(async (url) => (await site(new Request(url))).json()));
  assert.deepEqual(bodies[0], bodies[1]);
  const sorted = (keys: string[] = []): string[] => [...keys].sort();
  for (const [node, value] of [[index, bodies[0]], [index.properties?.endpoints ?? {}, bodies[0].endpoints]] as [Schema, object][]) {
    assert.deepEqual(sorted(Object.keys(node.properties ?? {})), sorted(Object.keys(value)));
    assert.deepEqual(sorted(node.required), sorted(Object.keys(value)));
  }
});
