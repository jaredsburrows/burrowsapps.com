// The Open Graph and Twitter tags of the legal, service, and developers pages: the same set as on the
// homepage, repeating the page's own title, description, and canonical URL.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { decodeEntities } from "./support/html-text.ts";
import { LEGAL_PAGES, CONTENT_PAGES } from "./support/pages.ts";
import { resolveSiteUrl } from "./support/site-map.ts";

const REPO = new URL("../", import.meta.url);
const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

type Tag = { key: string; value: string };

// Open Graph keys go in `property` and Twitter keys in `name`; a tag that uses
// the wrong attribute is not found, so its key is reported as missing.
const socialTags = (html: string): Tag[] =>
  [...html.matchAll(/<meta\s+(?:property="(og:[^"]+)"|name="(twitter:[^"]+)")\s+content="([^"]*)">/g)].map(
    ([, og, twitter, value]) => ({ key: og ?? twitter, value: decodeEntities(value) }),
  );

const valueOf = (tags: Tag[], key: string, page: string): string => {
  const tag = tags.find((candidate) => candidate.key === key);
  assert.ok(tag, `${page} has no ${key}`);
  return tag.value;
};

const only = (html: string, pattern: RegExp, what: string): string => {
  const match = html.match(pattern);
  assert.ok(match, `no ${what}`);
  return decodeEntities(match[1]);
};

// The tags that describe the site and its image rather than the page.
const SHARED_KEYS = [
  "og:type",
  "og:site_name",
  "og:image",
  "og:image:width",
  "og:image:height",
  "og:image:alt",
  "twitter:card",
  "twitter:site",
  "twitter:image",
  "twitter:image:alt",
];

for (const page of [...LEGAL_PAGES, ...CONTENT_PAGES]) {
  test(`S1: ${page} has the social tags of index.html, each once`, async () => {
    const expected = socialTags(await read("index.html")).map(({ key }) => key);
    assert.ok(expected.length > 0, "index.html has no social tags");
    assert.equal(new Set(expected).size, expected.length, "index.html repeats a social tag");
    assert.deepEqual(socialTags(await read(page)).map(({ key }) => key), expected);
  });

  test(`S2: the social tags of ${page} repeat its title, description, and canonical URL`, async () => {
    const html = await read(page);
    const tags = socialTags(html);
    const title = only(html, /<title>([^<]+)<\/title>/, "<title>");
    const description = only(html, /<meta name="description"\s+content="([^"]+)">/, "meta description");
    const canonical = only(html, /<link rel="canonical" href="([^"]+)">/, "canonical link");
    assert.equal(valueOf(tags, "og:title", page), title);
    assert.equal(valueOf(tags, "twitter:title", page), title);
    assert.equal(valueOf(tags, "og:description", page), description);
    assert.equal(valueOf(tags, "twitter:description", page), description);
    assert.equal(valueOf(tags, "og:url", page), canonical);
  });

  test(`S3: ${page} shares the card type, site, and image of index.html, and the image exists`, async () => {
    const home = socialTags(await read("index.html"));
    const tags = socialTags(await read(page));
    for (const key of SHARED_KEYS) {
      assert.equal(valueOf(tags, key, page), valueOf(home, key, "index.html"), `${page}: ${key}`);
    }
    for (const key of ["og:image", "twitter:image"]) {
      const image = valueOf(tags, key, page);
      assert.equal(resolveSiteUrl(image), "file", `${page}: ${image} does not resolve`);
    }
  });
}

test("S4: 404.html has no social tags, because it has no URL of its own", async () => {
  assert.doesNotMatch(await read("404.html"), /["'](?:og|twitter):/);
});
