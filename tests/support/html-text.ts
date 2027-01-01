import assert from "node:assert/strict";

// Helpers for comparing page text.

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&nbsp;": " ",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

export const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

// Repeats until no tag is left.
export const stripTags = (html: string): string => {
  let previous: string;
  let current = html;
  do {
    previous = current;
    current = previous.replace(/<[^>]+>/g, "");
  } while (current !== previous);
  return current;
};

export const decodeEntities = (text: string): string =>
  text.replace(/&(amp|nbsp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);

export const mainOf = (html: string): string => {
  const match = html.match(/<main\b[^>]*>([\s\S]*)<\/main>/i);
  assert.ok(match, "no <main> element");
  return match[1];
};

// Drops comments first.
export const textOf = (html: string): string => {
  let previous: string;
  let current = html;
  do {
    previous = current;
    current = previous.replace(/<!--[\s\S]*?-->/g, "");
  } while (current !== previous);
  return collapse(decodeEntities(stripTags(current)));
};
