// A post to the contact Worker from a page with JavaScript (JSON) and from one
// without it (form-encoded). Both must pass the same checks; only the shape of
// the answer differs. Siteverify and the email binding are stubbed: no network.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ruleFor, rulesOf } from "./support/css-rules.ts";
import { textOf } from "./support/html-text.ts";
// @ts-expect-error: plain JavaScript Worker with no type declarations.
import worker from "../workers/contact/index.js";

const ADDRESS = "contact@burrowsapps.com";
const TOKEN = "test-token";
const VALID = { name: "Ada Lovelace", email: "ada@example.com", message: "Hello", company: "", "cf-turnstile-response": TOKEN };

type Fields = Record<string, string>;
type Sent = { replyTo: string; text: string };

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const ENCODINGS = [
  {
    label: "JSON",
    type: "application/json",
    encode: (fields: Fields): string => JSON.stringify(fields),
    accepted: { status: 204, location: null },
    refused: (status: number) => ({ status, location: null }),
  },
  {
    label: "form-encoded",
    type: "application/x-www-form-urlencoded",
    encode: (fields: Fields): string => new URLSearchParams(fields).toString(),
    accepted: { status: 303, location: "https://burrowsapps.com/?sent=1#contact" },
    refused: () => ({ status: 303, location: "https://burrowsapps.com/?error=1#contact" }),
  },
] as const;

// Posts the fields with TURNSTILE_SECRET set and a Siteverify that passes every
// token, and returns the answer, the emails sent, and the tokens checked.
const submit = async (encoding: (typeof ENCODINGS)[number], fields: Fields) => {
  const sent: Sent[] = [];
  const checked: string[] = [];
  globalThis.fetch = (async (_url: string, init: { body: FormData }) => {
    checked.push(String(init.body.get("response")));
    return Response.json({ success: true, action: "contact", hostname: "burrowsapps.com" });
  }) as typeof fetch;
  const body = encoding.encode(fields);
  const response: Response = await worker.fetch(
    new Request("https://burrowsapps.com/api/contact", {
      method: "POST",
      headers: {
        Origin: "https://burrowsapps.com",
        "Content-Type": encoding.type,
        "Content-Length": String(new TextEncoder().encode(body).length),
        "CF-Connecting-IP": "203.0.113.7",
      },
      body,
    }),
    { TURNSTILE_SECRET: "test-secret", CONTACT: { send: async (message: Sent) => void sent.push(message) } },
  );
  return { answer: { status: response.status, location: response.headers.get("Location") }, sent, checked };
};

for (const encoding of ENCODINGS) {
  const { label } = encoding;

  test(`${label}: a valid message with a passing token is sent once`, async () => {
    const { answer, sent, checked } = await submit(encoding, VALID);
    assert.deepEqual(answer, encoding.accepted);
    assert.deepEqual(checked, [TOKEN]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].replyTo, VALID.email);
    assert.ok(sent[0].text.includes(`From: ${VALID.name} <${VALID.email}>`));
    assert.ok(sent[0].text.includes(`Message:\n${VALID.message}\n`));
  });

  for (const field of ["name", "email", "message"]) {
    for (const [kind, value] of [["empty", ""], ["whitespace-only", " \t\r\n\u00a0 "]] as const) {
      test(`${label}: a ${kind} ${field} is refused and nothing is sent`, async () => {
        const { answer, sent } = await submit(encoding, { ...VALID, [field]: value });
        assert.deepEqual(answer, encoding.refused(400));
        assert.equal(sent.length, 0);
      });
    }
  }

  // What a browser without JavaScript posts: the widget never ran, so the form
  // has no cf-turnstile-response field at all.
  test(`${label}: a message with no token is refused without asking Siteverify`, async () => {
    const { "cf-turnstile-response": _token, ...withoutToken } = VALID;
    const { answer, sent, checked } = await submit(encoding, withoutToken);
    assert.deepEqual(answer, encoding.refused(403));
    assert.equal(checked.length, 0);
    assert.equal(sent.length, 0);
  });

  test(`${label}: a filled honeypot looks like success, and nothing is checked or sent`, async () => {
    const { answer, sent, checked } = await submit(encoding, { ...VALID, company: "Acme" });
    assert.deepEqual(answer, encoding.accepted);
    assert.equal(checked.length, 0);
    assert.equal(sent.length, 0);
  });
}

test("without JavaScript the form says that it needs it and links the email address", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const form = html.match(/<form id="contact-form"[\s\S]*?<\/form>/)?.[0] ?? "";
  const notes = [...form.matchAll(/<noscript>([\s\S]*?)<\/noscript>/g)];
  assert.equal(notes.length, 1, "the form needs exactly one <noscript> note");
  const [note] = notes;
  assert.match(textOf(note[1]), /\bform needs JavaScript\b/);
  assert.ok(note[1].includes(`<a href="mailto:${ADDRESS}">${ADDRESS}</a>`), "the note does not link the address");
  // Read before anything is typed, not after.
  assert.ok(note.index < form.indexOf("<label"), "the note comes after the first field");
});

test("the note without JavaScript keeps space above the first field and reads as body text", async () => {
  const css = await readFile(new URL("../static/css/home.css", import.meta.url), "utf8");
  const note = ruleFor(rulesOf(css), ".form-card noscript p");
  assert.equal(note.get("margin"), "0 0 18px");
  assert.equal(note.get("font-size"), "15px");
  assert.equal(note.get("line-height"), "1.5");
});
