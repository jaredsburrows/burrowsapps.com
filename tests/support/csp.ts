// The Content-Security-Policy that _headers sets on every file, by directive.

import assert from "node:assert/strict";
import { headerRules } from "./static-site.ts";

export function policy(): Map<string, string[]> {
  const all = headerRules().find((rule) => rule.pattern === "/*");
  assert.ok(all, "no /* rule");
  const values = all.headers.filter(([name]) => name.toLowerCase() === "content-security-policy").map(([, value]) => value);
  assert.equal(values.length, 1, "the /* rule must set Content-Security-Policy exactly once");
  const directives = new Map<string, string[]>();
  for (const part of values[0].split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (!name) continue;
    assert.ok(!directives.has(name), `${name} is listed twice`);
    directives.set(name, sources);
  }
  return directives;
}
