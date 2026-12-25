// Writes ?v=<hash> onto every style and script URL in the HTML pages. Run it
// after changing a file in static/css or static/js, and commit the pages:
//   node tests/support/write-asset-versions.ts
// It is also how a merge conflict on one of those lines is settled: take either
// side, then run this. Running it again changes nothing.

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
