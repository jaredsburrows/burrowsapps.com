# burrowsapps.com

Burrows Applications website

[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](http://www.apache.org/licenses/LICENSE-2.0)
[![Build](https://github.com/jaredsburrows/burrowsapps.com/workflows/build/badge.svg)](https://github.com/jaredsburrows/burrowsapps.com/actions)
[![Twitter Follow](https://img.shields.io/twitter/follow/jaredsburrows.svg?style=social)](https://twitter.com/jaredsburrows)

The business website: static files and a small Cloudflare Worker (`burrowsapps-com`). There is no build step. Every push to `gh-pages` deploys.

## Develop

Preview with production routing and headers:

```
npx wrangler dev
```

For a quick look without the Worker, run `python3 -m http.server`.

Run the tests (Node 24 or later, nothing to install):

```
node --test "tests/*.test.ts" "workers/agent-readiness/*.test.ts"
```

Check the live site, or a preview if you pass its URL. This is read-only and never submits the contact form:

```
node tests/smoke/run.ts
```

`.github/workflows/smoke.yml` runs that check every day. It starts to fail two weeks before `security.txt` expires, so move `Expires` forward by then. For a local preview, start wrangler with `--host burrowsapps.com`, because the API, MCP, and A2A paths answer only on that host.

## Layout

| Path | What it is |
|---|---|
| `*.html`, `services/*.html` | The pages. Each has a markdown copy with the same name, except `404.html` |
| `static/` | Styles, scripts, and images |
| `workers/agent-readiness/` | The site's Worker |
| `workers/contact/` | The contact form's Worker, deployed by hand: `npx wrangler deploy --config workers/contact/wrangler.jsonc` |
| `_headers` | Headers for static files, including the Content-Security-Policy |
| `.assetsignore` | Generated list of the files that may be published |

### For agents and crawlers

| Path | What it is | Spec |
|---|---|---|
| `/robots.txt` | Crawl policy | [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309), [Content Signals](https://contentsignals.org/) |
| `/llms.txt` | Guide for language models | [llms.txt](https://llmstxt.org/) |
| `/*.md`, `/services/*.md` | Markdown copies, also served for `Accept: text/markdown` | [Markdown for Agents](https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/) |
| `/auth.md` | Documents the API, MCP, and A2A endpoints; none needs a login | [auth.md](https://workos.com/auth-md/docs/auth-md) |
| `/api/v1`, `/api/v1/openapi.json` | Read-only JSON API and its description | [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0) |
| `/mcp` | Read-only MCP server | [MCP](https://modelcontextprotocol.io/) |
| `/a2a` | Read-only A2A agent | [A2A](https://a2a-protocol.org/latest/specification/) |
| `/mcp/server-card`, `/.well-known/mcp/server-card.json` | MCP server card (generated) | SEP-2127 |
| `/.well-known/agent-card.json` | A2A agent card (generated) | [A2A](https://a2a-protocol.org/latest/specification/) |
| `/.well-known/api-catalog` | API catalog (generated) | [RFC 9727](https://www.rfc-editor.org/rfc/rfc9727) |
| `/.well-known/oauth-*` | OAuth metadata saying there is no login (generated) | [RFC 8414](https://www.rfc-editor.org/rfc/rfc8414), [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728) |
| `/.well-known/ai-catalog.json`, `/.well-known/ard.json` | ARD manifest, the same file twice | [ARD](https://github.com/ards-project/ard-spec) |
| `/.well-known/agent-skills/` | Agent skill and its index | [Agent Skills](https://github.com/cloudflare/agent-skills-discovery-rfc) |
| `/.well-known/security.txt` | Where to report a security problem | [RFC 9116](https://www.rfc-editor.org/rfc/rfc9116) |

The contact form also registers a [WebMCP](https://webmachinelearning.github.io/webmcp/) tool, `send_contact_message`. It fills in the form and leaves sending to the visitor.

The policy lives only in `robots.txt`: every crawler is allowed, with `search=yes, ai-input=yes, ai-train=yes`. If you change it, update `auth.md`, this line, section 6 of `terms.html`, and `tests/robots.test.ts`.

## Making changes

Some facts appear in more than one file. The tests fail if the copies disagree, unless the table says otherwise.

| To change | Also update |
|---|---|
| A page | Its `.md` copy. For a legal page, also the "Last revised" line and its `<lastmod>` in `sitemap.xml` |
| The footer or top bar | Every HTML page. The year updates itself |
| CSS or a script in `static/` | Run `node tests/support/write-asset-versions.ts`, which also settles merge conflicts on `?v=` lines |
| An inline script | Its hash in `_headers` |
| Title or search description | All three copies in `<head>`, plus the `Service` data on a service page. For the homepage, also `tests/home-content.test.ts` |
| A service | `facts.ts`, `index.html` (the card and `hasOfferCatalog`), `index.md`, and `SKILL.md` if the name changed. If it is new or moved, also `tests/service-groups.test.ts` |
| A technology | `index.html` (the chip and `knowsAbout`), `index.md`, `tests/home-content.test.ts` |
| Location or service area | `facts.ts`, `index.html` (the contact section and structured data), `index.md`, `SKILL.md` |
| The hero | `index.html`, `index.md`, `facts.ts`, the image alt text on every page, `tests/hero-positioning.test.ts`. Redo `static/img/og.jpg`; no test checks it |
| The form's choices | Only `index.html`. They must fit in the 200 characters kept for them in the message |
| The form's limits | `workers/contact/index.js` and `facts.ts` |
| `SKILL.md` | Its `sha256:` digest in `index.json`, from `shasum -a 256` |
| `ai-catalog.json` | Copy it over `ard.json` |
| A generated document | Edit its constant, then run `node workers/agent-readiness/tools/write-documents.ts` |
| `PUBLIC_LIMITER` | The figure in `auth.md` |
| The form's protection, or what the endpoints do | Sections 4 and 5 of `terms.html`. No test checks all of it |

`facts.ts` is in `workers/agent-readiness/`, and `SKILL.md` is in `.well-known/agent-skills/contact-burrows-applications/`.

### Publishing a file

1. Add it to `PUBLISHED_FILES` in `tests/support/published-files.ts`.
2. Run `node tests/support/write-assetsignore.ts`. Nothing outside that list is uploaded.
3. If it is not an HTML page and not in `static/` or `.well-known/`, add a `!` entry to `run_worker_first` in `wrangler.jsonc`.

### Adding a page

Publish the HTML and markdown files as above, then add the page to:

- `HTML_PAGES` in `tests/support/pages.ts`, and for a service page `SERVICE_PAGES` there and `SERVICE_OF` in `tests/service-pages.test.ts`
- `PAGES` in `workers/agent-readiness/handler.ts`
- `_headers`: the content type of `/name` and `/name.md`, and the canonical link for the markdown file
- `PAIRS` in `tests/markdown-parity.test.ts`
- `sitemap.xml`, `llms.txt`, and the vnu line in `.github/workflows/build.yml`
- its card in `index.html` and `index.md`, for a service page

## How it is served

The Worker runs for every path except the `!` entries in `run_worker_first`. Cloudflare serves those files directly.

- **Pages:** the Worker adds `Link` headers, a new CSP nonce, and the current year, and serves markdown to clients that ask for it. If it fails, the plain file is served.
- **Redirects:** other spellings of a page's address, such as `/privacy` and `/index.html`, are one `301` to the page. `/security.txt` goes to `/.well-known/security.txt`, and `/developers.md` to `/auth.md`.
- **Missing paths:** `404.html` with status `404`.

The nonce is for a script that Cloudflare adds to HTML. Pages are never cached, so an old page cannot be paired with a new nonce. Do not give `/` a cache lifetime in `_headers`.

Workers Free allows 100,000 requests a day, shared with the contact Worker. Past that, pages and endpoints answer `429` until the daily reset; static files keep working. There is no other server behind the Worker.

For requests that ask for markdown or come from Cloudflare Browser Rendering, the Worker logs one line with `"event":"probe"`. It holds no IP address, user agent, cookie, referrer, or query value.

## Deploy

`.github/workflows/build.yml` runs the checks, then deploys on a push to `gh-pages`. To deploy again without a commit, run it from the Actions tab.

The secret `CLOUDFLARE_API_TOKEN` has one permission: Account > Workers Scripts > Edit. It can replace or delete every Worker in the account, so give it an expiry of a year at most, rotate it before then, and never widen it.

To roll back, run these, then revert the commit so the next push does not deploy it again:

```
npx wrangler deployments list
npx wrangler rollback <version-id>
```

### Cloudflare settings outside this repository

- **Domain:** `burrowsapps.com` is a Custom Domain on the Worker `burrowsapps-com`. It is not in `wrangler.jsonc`, so a deploy cannot change it.
- **Redirect Rule for `www`:** filter `(http.host eq "www.burrowsapps.com" and not starts_with(http.request.uri.path, "/api/contact"))`, dynamic target `concat("https://burrowsapps.com", http.request.uri.path)`, status `301`, query string preserved.
- **DNS:** the Custom Domain owns the apex, and `www` is a proxied CNAME to it. Never add a record that points at GitHub. Keep the `_github-pages-challenge` TXT record: it stops anyone else from claiming the domain on GitHub Pages.

### DNS-AID record

This record says that `burrowsapps.com` serves the site's agent index (`/.well-known/ard.json`):

```
_index._agents.burrowsapps.com. 300 IN SVCB 1 burrowsapps.com. alpn="h2,h3" port=443
```

| Field | Value |
|---|---|
| Type | `SVCB` |
| Name | `_index._agents` |
| Priority | `1` |
| Target | `burrowsapps.com` |
| Value | `alpn="h2,h3" port=443` |
| TTL | `5 min` |

To check it, look for a record of type 64 and `"AD":true`:

```
curl -s -H 'accept: application/dns-json' 'https://cloudflare-dns.com/dns-query?name=_index._agents.burrowsapps.com&type=SVCB&do=1'
```

License
=======

```
Copyright (C) 2026 Jared Burrows

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

   https://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```
