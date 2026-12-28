import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { collapse, decodeEntities, mainOf, stripTags } from "./support/html-text.ts";
import { CONTENT_PAGES } from "./support/pages.ts";

const REPO = new URL("../", import.meta.url);

type Pair = {
  html: string;
  markdown: string;
  mustContain: readonly string[];
  // Exact markdown lines that have no heading, paragraph, or list item in the
  // <main> of the HTML page. Every other line must match one, word for word.
  added: readonly string[];
  // Exact markdown lines that match an HTML block except for letter case.
  caseOnly: readonly string[];
};

// One entry per page that has a hand-written markdown copy.
const PAIRS: readonly Pair[] = [
  {
    html: "index.html",
    markdown: "index.md",
    mustContain: ["contact@burrowsapps.com", "https://burrowsapps.com/privacy.html", "https://burrowsapps.com/terms.html"],
    added: [
      // The page title, which the HTML carries in <title> and the logo rather than in <main>.
      "# Burrows Applications",
      // The hero ticker, a <div> of <span>s rather than a paragraph.
      "Specialties: native mobile · cross-platform · web",
      // Contact details an agent cannot get from the form markup.
      "- Contact form: https://burrowsapps.com/#contact (name, email, and message are required; project type, platform, and timeline are optional)",
      "- Email: [contact@burrowsapps.com](mailto:contact@burrowsapps.com)",
      "- LinkedIn: https://linkedin.com/company/burrows-applications",
      "- X / Twitter: https://x.com/burrowsapps",
      // The footer links to the privacy policy, the terms of use, and the developers page, and the links on the service cards.
      "## More",
      "- [How I build iOS apps](https://burrowsapps.com/services/ios-app-development.html)",
      "- [How I build Android apps](https://burrowsapps.com/services/android-app-development.html)",
      "- [What Kotlin Multiplatform shares](https://burrowsapps.com/services/kotlin-multiplatform.html)",
      "- [How I build websites](https://burrowsapps.com/services/website-development.html)",
      "- [How AI fits into a website](https://burrowsapps.com/services/ai-integration.html)",
      "- [Developers: public API, MCP server, and A2A agent](https://burrowsapps.com/developers.html)",
      "- [Privacy Policy](https://burrowsapps.com/privacy.html)",
      "- [Terms of Use](https://burrowsapps.com/terms.html)",
    ],
    caseOnly: [],
  },
  {
    html: "privacy.html",
    markdown: "privacy.md",
    mustContain: [],
    // privacy.md is a legal text: nothing may be added to it.
    added: [],
    // The HTML writes the revision line in capitals as a visual style.
    caseOnly: ["Last revised · December 28, 2026"],
  },
  {
    html: "terms.html",
    markdown: "terms.md",
    mustContain: [],
    // terms.md is a legal text: nothing may be added to it.
    added: [],
    // The HTML writes the revision line in capitals as a visual style.
    caseOnly: ["Last revised · November 30, 2026"],
  },
  // The service pages and the developers page: the copy is the page's text and nothing else.
  ...CONTENT_PAGES.map((html) => ({ html, markdown: html.replace(/\.html$/, ".md"), mustContain: [], added: [], caseOnly: [] })),
];

// The fence around a code block and the rule under a table's header hold no text.
const MARKUP_ONLY = /^(?:```[a-z]*|\|(?:-+\|)+)$/;

const normalize = (text: string): string => collapse(text).toLowerCase();

// The lines of every code block, without the backticks that are also dropped from the markdown.
// tests/developers-page.test.ts compares the blocks character for character.
const codeLines = (main: string): string[] =>
  [...main.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi)].flatMap(([, inner]) => decodeEntities(stripTags(inner)).replaceAll("`", "").split("\n"));

// Headings, paragraphs, list items, table rows, and lines of code, as plain text with case kept. A <noscript>
// note is about the browser, not the page's content, so it has no markdown copy.
const htmlBlockText = (main: string): string[] =>
  [...main
    .replace(/<noscript>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<\/(td|th)>\s*<\1\b[^>]*>/gi, " | ")
    .matchAll(/<(h[1-4]|p|li|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map(([, , inner]) => decodeEntities(stripTags(inner)))
    .concat(codeLines(main))
    .map(collapse)
    .filter((block) => block !== "");

const htmlBlocks = (main: string): string[] => htmlBlockText(main).map(normalize);

const markdownLineText = (line: string): string =>
  collapse(line.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\| (.*) \|$/, "$1").replace(/\*\*|`/g, "").replace(/^(#{1,6} |- |\d+\. |> )/, ""));

const markdownText = (markdown: string): string => normalize(markdown.split("\n").map(markdownLineText).join("\n"));

const read = async (path: string): Promise<string> => readFile(new URL(path, REPO), "utf8");

for (const pair of PAIRS) {
  test(`${pair.markdown} contains every heading, paragraph, and list item of ${pair.html}`, async () => {
    const blocks = htmlBlocks(mainOf(await read(pair.html)));
    assert.ok(blocks.length > 0);
    const text = markdownText(await read(pair.markdown));
    for (const block of blocks) {
      assert.ok(text.includes(block), `${pair.markdown} is missing: "${block}"`);
    }
  });

  test(`every line of ${pair.markdown} is a heading, paragraph, or list item of ${pair.html}`, async () => {
    const blocks = new Set(htmlBlockText(mainOf(await read(pair.html))));
    const lowered = new Set([...blocks].map(normalize));
    const lines = (await read(pair.markdown)).split("\n").filter((line) => line.trim() !== "" && !MARKUP_ONLY.test(line));
    for (const line of lines) {
      const text = markdownLineText(line);
      if (blocks.has(text) || pair.added.includes(line)) continue;
      if (pair.caseOnly.includes(line) && lowered.has(normalize(text))) continue;
      assert.fail(`${pair.markdown} has a line that is not in the <main> of ${pair.html}: "${line}"`);
    }
    for (const allowed of [...pair.added, ...pair.caseOnly]) {
      assert.ok(lines.includes(allowed), `${pair.markdown} no longer has allow-listed line "${allowed}"`);
    }
  });

  test(`${pair.markdown} contains every link target in the <main> of ${pair.html}`, async () => {
    const main = mainOf(await read(pair.html));
    const source = await read(pair.markdown);
    for (const [, href] of main.matchAll(/href="([^"]+)"/g)) {
      if (href.startsWith("https://")) {
        assert.ok(source.includes(href), `${pair.markdown} is missing link ${href}`);
      } else if (href.startsWith("mailto:")) {
        const address = href.slice("mailto:".length).split("?")[0];
        assert.ok(source.includes(address), `${pair.markdown} is missing address ${address}`);
      } else if (href.startsWith("/") && href !== "/") {
        // A markdown file is read away from the site, so its links are absolute. "/" is the logo in the bar.
        assert.ok(source.includes(`](https://burrowsapps.com${href})`), `${pair.markdown} is missing link ${href}`);
      }
    }
    for (const required of pair.mustContain) {
      assert.ok(source.includes(required), `${pair.markdown} is missing ${required}`);
    }
  });

  test(`${pair.html} links to ${pair.markdown} as its markdown alternate`, async () => {
    const match = (await read(pair.html)).match(/<link rel="alternate" type="text\/markdown" href="([^"]+)"/);
    assert.ok(match, `${pair.html} has no markdown alternate link`);
    assert.equal(match[1], `/${pair.markdown}`);
  });
}
