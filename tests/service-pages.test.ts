// The pages about one service each: every one is found from its card on the
// homepage, describes itself to search engines, says something the others do
// not, and links only to what exists.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { COMPANY, SERVICES } from "../workers/agent-readiness/facts.ts";
import { PAGES } from "../workers/agent-readiness/handler.ts";
import { BROWSER_ACCEPT } from "../workers/agent-readiness/testing.ts";
import { ruleFor, rulesOf } from "./support/css-rules.ts";
import { decodeEntities, mainOf, textOf } from "./support/html-text.ts";
import { HTML_PAGES, SERVICE_PAGES } from "./support/pages.ts";
import { resolveSiteUrl } from "./support/site-map.ts";
import { site } from "./support/static-site.ts";

const SITE = "https://burrowsapps.com";
const read = async (path: string): Promise<string> => readFile(new URL(`../${path}`, import.meta.url), "utf8");

// The id in SERVICES that each page is about.
const SERVICE_OF: Readonly<Record<(typeof SERVICE_PAGES)[number], string>> = {
  "services/android-app-development.html": "android",
  "services/ios-app-development.html": "ios",
  "services/kotlin-multiplatform.html": "kotlin-multiplatform",
  "services/website-development.html": "web",
  "services/ai-integration.html": "ai-integration",
};

const NOTE = `I usually reply within one business day. ${COMPANY.location}`;

const one = (html: string, pattern: RegExp, what: string): string => {
  const found = [...html.matchAll(new RegExp(pattern, "g"))];
  assert.equal(found.length, 1, `expected one ${what}`);
  return textOf(decodeEntities(found[0][1]));
};
const titleOf = (html: string): string => one(html, /<title>([^<]+)<\/title>/, "title");
const headingOf = (html: string): string => one(html, /<h1>([\s\S]*?)<\/h1>/, "h1");
const descriptionOf = (html: string): string => one(html, /<meta name="description"\s+content="([^"]+)">/, "description");

const blocksOf = (html: string): string[] =>
  [...mainOf(html).matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(([, , inner]) => textOf(inner));
const linksOf = (html: string): string[] => [...mainOf(html).matchAll(/<a\b[^>]*\shref="([^"]+)"/g)].map(([, href]) => href);
const words = (text: string): string[] => text.toLowerCase().match(/[a-z0-9']+/g) ?? [];

test("SP1: no two pages of the site share a title, a description, or a heading, and each fits a search result", async () => {
  const pages = HTML_PAGES.filter((page) => page !== "404.html");
  const texts = await Promise.all(pages.map(read));
  for (const part of [titleOf, headingOf, descriptionOf]) {
    const values = texts.map(part);
    assert.equal(new Set(values).size, values.length, values.join(" / "));
  }
  for (const page of SERVICE_PAGES) {
    const html = await read(page);
    assert.ok(titleOf(html).length <= 60, `${page}: title of ${titleOf(html).length}`);
    assert.ok(titleOf(html).endsWith(" | Burrows Applications"), page);
    const { length } = descriptionOf(html);
    assert.ok(length >= 110 && length <= 160, `${page}: description of ${length}`);
  }
});

for (const page of SERVICE_PAGES) {
  test(`SP2: ${page} describes one Service by the Organization, and its place in the site`, async () => {
    const html = await read(page);
    const url = `${SITE}/${page}`;
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(blocks.length, 1);
    const data = JSON.parse(blocks[0][1]);
    assert.equal(data["@context"], "https://schema.org");
    const [service, breadcrumb, ...rest] = data["@graph"];
    assert.deepEqual(rest, []);
    const home = await read("index.html");
    assert.ok(home.includes(`"@id": "${SITE}/#organization"`), "the homepage has no such Organization");
    assert.deepEqual(service, {
      "@type": "Service",
      "@id": `${url}#service`,
      name: SERVICES.find(({ id }) => id === SERVICE_OF[page])?.name,
      serviceType: breadcrumb.itemListElement[1].name,
      description: SERVICES.find(({ id }) => id === SERVICE_OF[page])?.description,
      url,
      provider: { "@type": "Organization", "@id": `${SITE}/#organization`, name: COMPANY.name, url: COMPANY.website },
      areaServed: { "@type": "Country", name: COMPANY.areaServed },
    });
    assert.deepEqual(breadcrumb, {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: service.serviceType, item: url },
      ],
    });
  });

  test(`SP3: ${page} shows its category, four steps, and a way to get in touch, in at least 250 words`, async () => {
    const html = await read(page);
    const main = mainOf(html);
    const { category } = SERVICES.find(({ id }) => id === SERVICE_OF[page]) ?? { category: "" };
    assert.equal(one(main, /<div class="eyebrow">([^<]+)<\/div>/, "eyebrow"), category.toUpperCase());
    assert.ok(words(textOf(main)).length >= 250);
    const steps = main.match(/<h2>How it goes<\/h2>\s*<ol>([\s\S]*?)<\/ol>/);
    assert.ok(steps, "no steps");
    assert.equal(steps[1].match(/<li>/g)?.length, 4);
    assert.ok(linksOf(html).includes("/#contact"), "no link to the form");
    assert.equal(blocksOf(html).at(-1), NOTE);
    const related = main.match(/<h2>Related services<\/h2>\s*<ul>([\s\S]*?)<\/ul>/);
    assert.ok(related && related[1].split("<li>").length > 2, "fewer than two related services");
    const levels = [...html.matchAll(/<h([1-6])\b/g)].map(([, level]) => Number(level));
    assert.deepEqual(levels, [1, ...levels.slice(1).map(() => 2)]);
  });

  test(`SP4: ${page} promises no price and no length of time`, async () => {
    const text = textOf(mainOf(await read(page))).replace(NOTE, "");
    assert.doesNotMatch(text, /\$|\b(?:\d+|one|two|three|a few)[ -](?:hours?|days?|weeks?|months?)\b|\bon time\b|\bfixed price\b/i);
  });

  test(`SP5: every link on ${page} resolves, and none leads back to the page itself`, async () => {
    const ids = new Set([...(await read("index.html")).matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id));
    const links = linksOf(await read(page));
    for (const href of links) {
      const url = new URL(href, `${SITE}/${page}`);
      assert.equal(url.origin, SITE, `${href} leaves the site`);
      assert.notEqual(resolveSiteUrl(href), null, `${href} does not resolve`);
      assert.notEqual(url.pathname, `/${page}`, `${href} is the page itself`);
      if (url.hash) assert.ok(url.pathname === "/" && ids.has(url.hash.slice(1)), `${href} names no id on the homepage`);
    }
  });

  test(`SP6: ${page} is linked once from its own card on the homepage, and from index.md`, async () => {
    const home = await read("index.html");
    const card = home.match(new RegExp(`<article class="service" id="service-${SERVICE_OF[page]}">([\\s\\S]*?)</article>`))?.[1] ?? "";
    const link = card.match(new RegExp(`<a class="service-link" href="/${page}">([^<]+)</a>`));
    assert.ok(link, "no link on the card");
    assert.equal(linksOf(home).filter((href) => href === `/${page}`).length, 1);
    assert.ok((await read("index.md")).includes(`- [${link[1]}](${SITE}/${page})`));
  });

  test(`SP7: /${page} is served at that address only, as HTML or as its markdown copy`, async () => {
    const path = page.replace(/\.html$/, "");
    assert.deepEqual(PAGES[`/${page}`], {
      asset: `/${path}`,
      markdown: `/${path}.md`,
      links: [{ href: `/${path}.md`, rel: "alternate", type: "text/markdown" }],
    });
    const ask = (at: string, accept = BROWSER_ACCEPT): Promise<Response> =>
      site(new Request(`${SITE}${at}`, { headers: { Accept: accept, "Sec-Fetch-Mode": "navigate" } }));
    const html = await ask(`/${page}`);
    assert.equal(html.status, 200);
    assert.equal(html.headers.get("Content-Type"), "text/html; charset=utf-8");
    assert.ok(html.headers.has("Content-Security-Policy"));
    const markdown = await ask(`/${page}`, "text/markdown");
    assert.equal(await markdown.text(), await read(`${path}.md`));
    for (const spelling of [`/${path}`, `/${path}/`]) {
      const response = await ask(`${spelling}?utm_source=x`);
      assert.equal(response.status, 301, spelling);
      assert.equal(response.headers.get("Location"), `/${page}?utm_source=x`, spelling);
    }
  });
}

test("SP8: a card links a page only when that service has one, and each page is a different service", async () => {
  const linked = [...(await read("index.html")).matchAll(/<a class="service-link" href="\/([^"]+)">/g)].map(([, href]) => href);
  assert.deepEqual([...linked].sort(), [...SERVICE_PAGES].sort());
  assert.equal(new Set(Object.values(SERVICE_OF)).size, SERVICE_PAGES.length);
});

// A run of this many words that two pages share is copied text, not a coincidence.
const RUN = 8;
const runsOf = (blocks: string[]): Set<string> =>
  new Set(blocks.flatMap((block) => {
    const all = words(block);
    return all.slice(0, Math.max(0, all.length - RUN + 1)).map((_word, at) => all.slice(at, at + RUN).join(" "));
  }));

test(`SP9: no two service pages share a run of ${RUN} words, apart from the closing note`, async () => {
  const pages = await Promise.all(SERVICE_PAGES.map(async (page) => ({
    page,
    runs: runsOf(blocksOf(await read(page)).filter((block) => block !== NOTE)),
  })));
  for (const [index, { page, runs }] of pages.entries()) {
    for (const other of pages.slice(index + 1)) {
      assert.deepEqual([...runs].filter((run) => other.runs.has(run)), [], `${page} and ${other.page}`);
    }
  }
});

test("SP10: the link on a card and the button on a page are at least 44px tall", async () => {
  const rules = rulesOf(await read("static/css/home.css"));
  assert.equal(ruleFor(rules, ".service-link").get("min-height"), "44px");
  // 13px above and below a line of 18px.
  const button = ruleFor(rules, ".page-cta .pill");
  assert.equal(button.get("padding"), "13px 26px");
  assert.equal(button.get("line-height"), "18px");
});

test("SP11: a heading that wraps splits evenly, with no word left alone", async () => {
  const rules = rulesOf(await read("static/css/home.css"));
  for (const selector of [".page h1", ".page h2"]) assert.equal(ruleFor(rules, selector).get("text-wrap"), "balance", selector);
});

test("SP12: what the Kotlin page says about the web's Beta status is dated", async () => {
  for (const page of ["services/kotlin-multiplatform.html", "services/kotlin-multiplatform.md"]) {
    assert.match((await read(page)).replace(/\s+/g, " "), /as of [A-Z][a-z]+ 20\d\d Compose Multiplatform for the web is still in Beta/, page);
  }
});

// What the AI page says about this site has to stay true of it.
test("SP13: the interfaces the AI page offers as examples answer, and the tool it describes leaves sending to the person", async () => {
  const main = mainOf(await read("services/ai-integration.html"));
  const examples = main.match(/This site offers four[\s\S]*?<ul>([\s\S]*?)<\/ul>/);
  assert.ok(examples, "no list of examples");
  const links = [...examples[1].matchAll(/href="([^"]+)"/g)].map(([, href]) => href);
  assert.deepEqual(links, ["/api/v1", "/mcp/server-card", "/.well-known/agent-card.json", "/#contact"]);
  assert.equal(examples[1].match(/<li>/g)?.length, 4);
  for (const href of links) assert.equal((await site(new Request(new URL(href, SITE)))).status, 200, href);
  const card = await (await site(new Request(`${SITE}/.well-known/agent-card.json`))).json();
  assert.ok(card.description.includes("fixed company data chosen by simple rules, not generated text"));
  assert.ok((await read("static/js/home.js")).includes("does not send it: the user confirms"));
});
