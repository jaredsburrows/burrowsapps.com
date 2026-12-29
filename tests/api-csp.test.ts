// JSON the Worker builds is data, never a page: its policy lets it load
// nothing and be framed by no one. The pages keep the policy in _headers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { route } from "../workers/agent-readiness/router.ts";
import { fakeLimiter, makeBaseEnv, makeDeps } from "../workers/agent-readiness/testing.ts";
import { site } from "./support/static-site.ts";

const SITE = "https://burrowsapps.com";
const POLICY = "default-src 'none'; frame-ancestors 'none'";
const JSON_TYPE = /^application\/(?:json|[\w.+-]+\+json)$/;

const rpc = (path: string, message: unknown, headers: Record<string, string> = {}): Request =>
  new Request(`${SITE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof message === "string" ? message : JSON.stringify(message),
  });
const get = (path: string, method = "GET"): Request => new Request(`${SITE}${path}`, { method });

const initialize = {
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } },
};
const sendMessage = {
  jsonrpc: "2.0", id: 1, method: "SendMessage",
  params: { message: { messageId: "m-1", role: "ROLE_USER", parts: [{ text: "What do you build?" }] } },
};

const RESPONSES: [string, number, () => Request][] = [
  ...["/api/v1", "/api/v1/", "/api/v1/company", "/api/v1/services", "/api/v1/status", "/api/v1/openapi.json"].flatMap(
    (path): [string, number, () => Request][] => [
      [`GET ${path}`, 200, () => get(path)],
      [`HEAD ${path}`, 200, () => get(path, "HEAD")],
      [`POST ${path}`, 405, () => get(path, "POST")],
    ],
  ),
  ["an unknown API path", 404, () => get("/api/v1/nope")],
  ["an unknown path under /mcp/", 404, () => get("/mcp/nope")],
  ["GET /mcp", 405, () => get("/mcp")],
  ["GET /a2a", 405, () => get("/a2a")],
  ["an MCP result", 200, () => rpc("/mcp", initialize)],
  ["an MCP parse error", 400, () => rpc("/mcp", "{bad")],
  ["an A2A result", 200, () => rpc("/a2a", sendMessage, { "A2A-Version": "1.0" })],
  ["an A2A parse error", 200, () => rpc("/a2a", "{bad", { "A2A-Version": "1.0" })],
];

function assertPolicy(response: Response, label: string): void {
  assert.match(response.headers.get("Content-Type") ?? "", JSON_TYPE, label);
  assert.equal(response.headers.get("Content-Security-Policy"), POLICY, label);
}

for (const [label, status, request] of RESPONSES) {
  test(`AC1: ${label} carries the policy`, async () => {
    const response = await site(request());
    assert.equal(response.status, status);
    assertPolicy(response, label);
  });
}

test("AC2: a rate-limited answer carries the policy on all three endpoints", async () => {
  for (const request of [get("/api/v1/company"), rpc("/mcp", initialize), rpc("/a2a", sendMessage)]) {
    const response = await site(request, { ...makeBaseEnv(), PUBLIC_LIMITER: fakeLimiter(0) });
    assert.equal(response.status, 429, request.url);
    assertPolicy(response, request.url);
  }
});

test("AC3: an internal error carries the policy", async (t) => {
  t.mock.method(console, "error", () => {});
  const deps = makeDeps({
    now() {
      throw new Error("no clock");
    },
  });
  const response = await route(get("/api/v1/status"), makeBaseEnv(), deps);
  assert.equal(response.status, 500);
  assertPolicy(response, "500");
});

test("AC4: the pages and the static JSON documents keep the one policy from _headers", async () => {
  for (const path of ["/", "/privacy.html", "/nope", "/.well-known/agent-card.json"]) {
    const policy = (await site(get(path))).headers.get("Content-Security-Policy") ?? "";
    assert.match(policy, /^default-src 'self'; /, path);
    assert.ok(!policy.includes(POLICY), path);
  }
});
