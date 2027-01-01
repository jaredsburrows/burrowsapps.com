// Run this after changing PUBLISHED_FILES.

import { writeFile } from "node:fs/promises";
import { assetsIgnore } from "./published-files.ts";

await writeFile(new URL("../../.assetsignore", import.meta.url), assetsIgnore());
console.log("wrote .assetsignore");
