// node tests/smoke/run.ts [base-url]
// Checks the live site by default. Read-only.

import { format, runChecks } from "./checks.ts";
import { makeClient } from "./client.ts";

const base = new URL(process.argv[2] ?? "https://burrowsapps.com");
const results = await runChecks(makeClient(base));
console.log(`${base.origin}\n${format(results)}`);
process.exitCode = results.every(({ error }) => error === null) ? 0 : 1;
