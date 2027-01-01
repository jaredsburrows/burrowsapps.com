// Updates ?v=<hash> in every page. Run it after changing static/css or static/js,
// or to settle a merge conflict on those lines.

import { readFile, writeFile } from "node:fs/promises";
import { stampAssetVersions } from "./asset-versions.ts";
import { HTML_PAGES } from "./pages.ts";

for (const page of HTML_PAGES) {
  const url = new URL(`../../${page}`, import.meta.url);
  const html = await readFile(url, "utf8");
  const stamped = stampAssetVersions(html);
  if (stamped === html) {
    console.log(`${page} is up to date`);
  } else {
    await writeFile(url, stamped);
    console.log(`updated ${page}`);
  }
}
