# burrowsapps.com

Burrows Applications website

[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](http://www.apache.org/licenses/LICENSE-2.0)
[![Build](https://github.com/jaredsburrows/burrowsapps.com/workflows/build/badge.svg)](https://github.com/jaredsburrows/burrowsapps.com/actions)
[![Twitter Follow](https://img.shields.io/twitter/follow/jaredsburrows.svg?style=social)](https://twitter.com/jaredsburrows)

Business website: static files plus a small Worker, served by Cloudflare as the Worker `burrowsapps-com`. No build step. CI deploys it on every push to `gh-pages`.

### Preview the website

Open `index.html` in a browser, or serve the directory:

```
python3 -m http.server
```

For a preview with production routing, `_headers`, and the 404 page:

```
npx wrangler dev
```

### Agent readiness

Files and endpoints that tell AI agents and crawlers what this site is and how to use it. Everything here describes something the site really has. There is no login: nothing on the site takes a credential, and the OAuth documents and `auth.md` exist to say so.

#### What is published

| Path | Purpose | Served by | Spec |
|---|---|---|---|
| `/robots.txt` | Crawl policy, with explicit groups for AI crawlers and a `Content-Signal` line in every group | File | [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309), [Content Signals](https://contentsignals.org/) |
| `/index.md`, `/privacy.md`, `/terms.md` | Markdown versions of `/`, `/privacy.html`, and `/terms.html`; also served from those URLs to `Accept: text/markdown` | File, negotiated by the Worker | [Markdown for Agents](https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/) |
| `/services/*.md` | The same for the page of each service, `/services/<name>.html` | File, negotiated by the Worker | [Markdown for Agents](https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/) |
| `/llms.txt` | A short guide for language models: what the company does, with a link to every markdown file | File | [llms.txt](https://llmstxt.org/) |
| `/.well-known/agent-skills/index.json` and the skill it lists | What Burrows Applications builds and how to get in touch | File | [Agent Skills Discovery v0.2.0](https://github.com/cloudflare/agent-skills-discovery-rfc) |
| `/.well-known/ai-catalog.json`, `/.well-known/ard.json` | ARD manifest: the skill, the MCP server, the A2A agent, and the public API. Identical bytes at both paths | File | [ARD](https://github.com/ards-project/ard-spec) |
| `/developers.html`, `/developers.md` | Documentation for the API, the MCP server, the A2A agent, and the WebMCP tool, with examples; the same text for people and for agents | File, negotiated by the Worker | |
| `/api/v1`, `/api/v1/company`, `/api/v1/services`, `/api/v1/status` | Read-only JSON API with the company facts from `workers/agent-readiness/facts.ts` | Worker | |
| `/api/v1/openapi.json` | OpenAPI 3.1 description of that API | Worker | [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0) |
| `/.well-known/api-catalog` | API catalog listing the API, the MCP server, and the A2A agent | File, generated | [RFC 9727](https://www.rfc-editor.org/rfc/rfc9727) |
| `/mcp` | Stateless, read-only MCP server with three tools (2026-07-28, plus the `initialize` handshake for 2025-06-18 and 2025-11-25 clients) | Worker | [MCP](https://modelcontextprotocol.io/) |
| `/mcp/server-card`, `/.well-known/mcp/server-card.json` | MCP server card, one document at both paths | File, generated | SEP-2127 |
| `/a2a` | Stateless, read-only A2A agent (protocol 1.0, JSON-RPC) with three skills; answers every `SendMessage` with a message, never a task | Worker | [A2A](https://a2a-protocol.org/latest/specification/) |
| `/.well-known/agent-card.json` | A2A Agent Card for `/a2a` | File, generated | [A2A](https://a2a-protocol.org/latest/specification/) |
| `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource` | OAuth metadata that says `"status": "not_offered"`: no authorization server runs here | File, generated | [RFC 8414](https://www.rfc-editor.org/rfc/rfc8414), [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728) |
| `/auth.md` | Says that no authentication is required, offered, or possible, and that `/api/contact` is meant only for the contact form | File | [auth.md](https://workos.com/auth-md/docs/auth-md) |
| `/.well-known/security.txt` | Where to report a security problem; `/security.txt` redirects to it. Move `Expires` forward before it passes | File | [RFC 9116](https://www.rfc-editor.org/rfc/rfc9116) |
| `static/js/home.js` | Runs the contact form: checks the fields, loads Cloudflare Turnstile when the visitor nears or touches the form, sends the message with any chosen project type, platform, and timeline at its top, reports how a form posted before it ran went (`/?sent=1`, `/?error=1`), and registers the WebMCP tool `send_contact_message` in browsers that support it; the tool fills in the form and leaves sending to the visitor | File | [WebMCP](https://webmachinelearning.github.io/webmcp/) |
| `static/js/year.js` | Keeps the footer's copyright year current | File | |
| `_index._agents.burrowsapps.com` | DNS-AID record (see below) | DNS | DNS-AID draft |

"Generated" files are written from constants in the Worker source by `workers/agent-readiness/tools/write-documents.ts` and committed.

#### Keeping things in sync

The tests fail when any of these drift:

- Edit a page that has a markdown copy (`index.html`, `privacy.html`, `terms.html`, `developers.html`, and every page in `services/`): make the same edit in the `.md` file of the same name.
- Edit a service page: its description is in four places, all in the page (the search description, the Open Graph and Twitter ones, and the `Service` structured data). No sentence may be shared with another service page, and the claims the homepage may not make (numbers, names, guarantees, vendors) are refused there too.
- Edit the company facts in `workers/agent-readiness/facts.ts`: they must still appear in `index.md` or `SKILL.md`, and the form limits must equal the ones in `workers/contact/index.js`, except that the message limit is 200 lower: the form adds the optional choices to the message.
- Edit the choices in the contact form (project type, platform, timeline): only in `index.html`. The WebMCP tool reads them from the page. A test fails if the longest ones no longer fit in those 200 characters.
- Change `PUBLIC_LIMITER` in the root `wrangler.jsonc`: change the figure in `developers.html` and `developers.md` too (the page also gives it in its descriptions).
- Edit an example in `developers.html` or `developers.md`: change both. `tests/developers-page.test.ts` runs every example against the Worker.
- Edit `CATALOG`, `CARD`, `AGENT_CARD`, or the OAuth documents: run `node workers/agent-readiness/tools/write-documents.ts` and commit the result.
- Publish a new file: add it to `PUBLISHED_FILES` in `tests/support/published-files.ts`, run `node tests/support/write-assetsignore.ts`, and commit both. Nothing else is uploaded. A file that is not an HTML page, outside `static/` and `.well-known/`, also needs a `!` entry in `run_worker_first` in `wrangler.jsonc`, or every request for it runs the Worker.
- Edit `SKILL.md`: recompute its digest and put it in `index.json` as `sha256:<hash>`:

  ```
  shasum -a 256 .well-known/agent-skills/contact-burrows-applications/SKILL.md
  ```

- Edit `.well-known/ai-catalog.json`: copy it over `.well-known/ard.json` (`cp .well-known/ai-catalog.json .well-known/ard.json`).
- Add anything that reads a credential or answers `401`: the OAuth documents and `auth.md` are then wrong, and a test says so.
- Edit a service: change it in `workers/agent-readiness/facts.ts`, in its card in `index.html`, in `index.md`, and in the `hasOfferCatalog` block in `index.html`; a changed name also in the list in `SKILL.md` (then recompute the digest). The tests fail until all of them agree. Its `category` is the heading of its group in the same three texts; a new or moved service also changes `GROUPS` in `tests/service-groups.test.ts`.
- Change the location or the service area: change `COMPANY` in `workers/agent-readiness/facts.ts`, the contact section and the Organization's `address` and `areaServed` in `index.html`, `index.md`, and `SKILL.md` (then recompute the digest).
- Edit the "How I work" steps: change `index.html` and `index.md`; a test compares them.
- Add or remove a technology: change the chip in `index.html`, the list in `index.md`, `knowsAbout` in the structured data, and the approved list in `tests/home-content.test.ts`.
- Change the homepage title or search description: change all three copies in `<head>` (the tag itself, the Open Graph one, the Twitter one) and the constant in `tests/home-content.test.ts`.
- Change the hero's heading or tagline: change `index.html`, `index.md`, `COMPANY.tagline` in `workers/agent-readiness/facts.ts` for the tagline, both image alt texts in `<head>` of every page but `404.html`, and the constant in `tests/hero-positioning.test.ts`. `static/img/og.jpg` (1200 by 630) is a picture of the hero, so render it again; no test reads the words in it.
- Change `static/css/home.css` or a script in `static/js/`: run `node tests/support/write-asset-versions.ts` and commit the pages it rewrites. Every page loads these files as `?v=<hash of the file>`, and browsers keep them for a year without asking again, so a stale hash would leave visitors on the old file; a test fails until the hashes match. The same command settles a merge conflict on one of those lines: take either side, then run it.
- Revise a legal page (`privacy.html`, `terms.html`): change the "Last revised" line in the page and in its markdown file, and the page's `<lastmod>` in `sitemap.xml`.
- Change the footer: make the same change in every HTML page; a test compares them. The year in the HTML is what shows without JavaScript. `static/js/year.js` moves it forward, so it needs no yearly edit.
- Change the bar at the top: make the same change in every HTML page; a test compares them. The links that point at homepage sections start with `#` on the homepage and `/#` elsewhere. Every page also starts with a skip link: to `#contact` on the homepage, to `<main id="content">` elsewhere.
- Change how the contact form is protected, what `/api/v1`, `/mcp`, or `/a2a` do, or the policy in `robots.txt`: sections 4, 5, and 6 of `terms.html` describe them. Revise the Terms if they no longer hold.
- Add a page: the HTML file and, if it has one, its markdown copy, both in `PUBLISHED_FILES` (then regenerate `.assetsignore`); `HTML_PAGES` in `tests/support/pages.ts` (a service page in `SERVICE_PAGES`, and in `SERVICE_OF` in `tests/service-pages.test.ts`, with a link on its card in `index.html` and in `index.md`); a `Content-Type` rule in `_headers` for the path it is served at (`/name`, not `/name.html`) and one for the markdown file, with a `Link` header naming the page as canonical; the vnu line in `.github/workflows/build.yml`; `sitemap.xml` if it is indexable; the shared footer and the `year.js` line (then run `node tests/support/write-asset-versions.ts`). For a markdown copy also: `PAGES` in `workers/agent-readiness/handler.ts` (which also redirects `/name` and `/name/`), a `!/name.md` entry in `run_worker_first` in `wrangler.jsonc` (the page itself needs none), `PAIRS` in `tests/markdown-parity.test.ts`, and a line in `llms.txt`.

#### Running the tests

Node 24 or later, no install step:

```
node --test "tests/*.test.ts" "workers/agent-readiness/*.test.ts"
```

#### How it is served

`wrangler.jsonc` at the repository root deploys this directory as static assets with the Worker in `workers/agent-readiness`. `assets.run_worker_first` sends every path to the Worker (`/*`) except the files that are not HTML pages (the `!` entries), which the asset router serves. The Worker answers:

- `/`, `/privacy.html`, `/terms.html`, `/developers.html`, and the pages in `/services/`: the Worker adds `Link` headers and answers `Accept: text/markdown` with the markdown file (`Cache-Control: private, no-store`, `Vary: Accept`); browsers still get HTML. The query string is not part of the match, so `/?utm_source=x` runs the Worker too. The Worker reads the pages through the `ASSETS` binding: `/`, `/privacy`, `/services/kotlin-multiplatform`, and so on, where the asset router serves the `.html` files.
- `/index.html` and `/index`, `/privacy` and `/privacy/`, and the same two forms of every other page: the Worker answers one `301` to `/`, `/privacy.html`, or the other page's `.html` address, with the query string kept, so each page has one address. `REDIRECTS` in `workers/agent-readiness/handler.ts` derives them from `PAGES`. The form without `.html` is also the path it reads the file at; a read through the `ASSETS` binding goes to the asset router and does not run the Worker again.
- `/security.txt`: the Worker answers one `301` to `/.well-known/security.txt`.
- `/mcp`: the MCP server.
- `/a2a`: the A2A agent. Its card is a file.
- `/api/v1` and `/api/v1/*` (which covers `/api/v1/`): the JSON API, rate limited by `PUBLIC_LIMITER`, with a clock in `/status`.

The paths the Worker answers itself never fall through to a file; an internal error there is a JSON `500`. If decorating a page fails, the visitor gets the plain file.

Every HTML response from the Worker, the 404 page included, carries a new nonce in the `script-src` of its `Content-Security-Policy` (`workers/agent-readiness/nonce.ts`). Cloudflare adds an inline script to HTML at the edge that differs on every request, so no hash can allow it; it reads the nonce from the header and puts it on that script. A page is therefore always answered in full, never `304`, and sent as `private, no-cache` without an `ETag`, so an old body is never paired with a new nonce. If the Worker fails, the page keeps the policy in `_headers`.

Every other file costs no Worker request. A path with no file runs the Worker, which returns `404.html` with status `404`. That is why the list is `/*` with exceptions and not a list of the paths that need code: given such a list, the asset router answers a missing path itself, without the nonce. In `/static/` and `/.well-known/`, which hold no page, it still does. `/404.html` redirects to `/404`.

- `_headers` sets CORS and `nosniff` on every file, cache lifetimes for `static/` and the favicon, the markdown content type, a `Link: rel="canonical"` header on each markdown copy of a page, `X-Robots-Tag: noindex` on `auth.md` (which has no HTML page), and the type, cache, and `Link` headers of the generated documents. Responses the Worker builds itself (the API, the MCP server, the A2A agent, the markdown variants) set their own headers in code, with `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` on every JSON body; the HTML pages, read through the binding, keep the headers `_headers` gives their files, apart from the nonce and `Cache-Control`. `/` must never be given a cache lifetime: it has two representations, and a test fails if a rule for it is added.
- `.assetsignore` is an allowlist generated from `PUBLISHED_FILES` in `tests/support/published-files.ts`: it ignores everything, then re-includes each published folder and file. `wrangler deploy` uploads the working tree, not only committed files, so a denylist would publish any stray file (a `.env`, a `.dev.vars`, a backup). A test fails when `.assetsignore` differs from the list, when a listed file is missing, or when a file in a published folder is not listed.

Workers Free allows 100,000 Worker requests a day per account, shared with the contact Worker. Every page view counts, and so does every request for a path with no file, bots looking for one included. Files that are not HTML pages do not count. Over the limit those files are still served, and everything else (the pages, the redirects, `/mcp`, `/a2a`, `/api/v1`, missing paths) answers `429` until the daily reset.

There is no origin behind the Worker: GitHub Pages is switched off, so an uncaught error is an error page, not a fallback copy of the site.

#### Deploy

CI deploys: `.github/workflows/build.yml` runs the checks, and on a push to `gh-pages` the "Deploy to Cloudflare" job runs `wrangler deploy` with the repository secret `CLOUDFLARE_API_TOKEN`. The token is a Cloudflare user API token with exactly one permission, Account > Workers Scripts > Edit. Cloudflare cannot scope it to one Worker: it can replace or delete every Worker in the account, the contact Worker included. Give it an expiry (a year at most) and rotate it before then; never widen it. Pull requests run only the checks, ending with a credential-free `wrangler deploy --dry-run`.

To deploy again without a new commit, run the workflow from the Actions tab on `gh-pages`.

To roll back, list the versions and roll back to one, then revert the commit so the next push does not deploy it again:

```
npx wrangler deployments list
npx wrangler rollback <version-id>
```

#### Cloudflare settings outside this repository

- Custom Domain: `burrowsapps.com` on the Worker `burrowsapps-com` (DNS lists it as a `Worker` record). It is not in `wrangler.jsonc`, so a deploy never changes it and the deploy token needs no zone permission. The contact Worker's routes, `burrowsapps.com/api/contact*` and `www.burrowsapps.com/api/contact*`, still answer those paths: checked 2026-11-27, `OPTIONS /api/contact` gets the contact Worker's `204` with `Access-Control-Allow-Methods: POST, OPTIONS`.
- Redirect Rule for `www`: filter `(http.host eq "www.burrowsapps.com" and not starts_with(http.request.uri.path, "/api/contact"))`, dynamic target `concat("https://burrowsapps.com", http.request.uri.path)`, status `301`, query string preserved.
- Apex DNS: no `A` or `AAAA` records and none pointing at GitHub; the Custom Domain owns the apex. The `www` record is a proxied CNAME to the apex. GitHub Pages is switched off for this repository. Keep the `_github-pages-challenge` TXT record: it keeps `burrowsapps.com` verified to the GitHub account, so no one else can claim the name on their own Pages site. Never add a DNS record that points at GitHub.
- The DNS-AID record below.

#### DNS records

One DNS-AID record, created in the Cloudflare dashboard. The zone is already DNSSEC-signed. Zone-file form:

```
_index._agents.burrowsapps.com. 300 IN SVCB 1 burrowsapps.com. alpn="h2,h3" port=443
```

DNS > Records > Add record:

| Field | Value |
|---|---|
| Type | `SVCB` |
| Name | `_index._agents` |
| Priority | `1` |
| Target | `burrowsapps.com` |
| Value | `alpn="h2,h3" port=443` |
| TTL | `5 min` |

It says the site's agent index (`/.well-known/ard.json`) is served by `burrowsapps.com` on port 443. Check it after saving:

```
curl -s -H 'accept: application/dns-json' 'https://cloudflare-dns.com/dns-query?name=_index._agents.burrowsapps.com&type=SVCB&do=1'
```

The answer must contain a record of type 64 and `"AD":true`. A resolver that asked before the record existed may answer "no data" for up to 30 minutes.

#### Smoke test

```
node tests/smoke/run.ts
```

Checks the live site without changing anything: every page in the live sitemap (status, headers, a new CSP nonce that allows every script, the markdown version), the 404 page, the redirects, every link on the pages, `robots.txt`, `security.txt`, the API, the MCP server, and the A2A agent. It prints one line per check and exits with `1` if one fails. Give another base URL to check that instead, such as a local preview. The Worker answers `/api/v1`, `/mcp`, and `/a2a` only when the host it sees is `burrowsapps.com`, so on a preview that does not present that host those checks fail.

It never touches the contact form: `guard` in `tests/smoke/client.ts` refuses every request to `/api/contact`, and any `POST` other than to `/mcp` and `/a2a`. `.github/workflows/smoke.yml` runs it every day and from the Actions tab. "Cloudflare answered with a bot challenge" means Cloudflare refused the runner, not that the site is broken. The run also fails from two weeks before `security.txt` expires.

#### Checks after a deploy

```
curl -sI https://burrowsapps.com/ | grep -i '^link:'
curl -s -D - -o /dev/null -H 'Accept: text/markdown' https://burrowsapps.com/ | grep -iE '^(content-type|cache-control|vary|x-markdown-tokens):'
curl -s -D - -o /dev/null -H 'Accept: text/markdown' 'https://burrowsapps.com/?cb=1' | grep -i '^content-type:'
curl -s -o /dev/null -w '%{content_type}\n' https://burrowsapps.com/
curl -s -o /dev/null -w '%{content_type}\n' https://burrowsapps.com/.well-known/api-catalog
curl -s https://burrowsapps.com/api/v1/status
curl -s -o /dev/null -w '%{content_type}\n' https://burrowsapps.com/.well-known/oauth-authorization-server
curl -s -o /dev/null -w '%{content_type}\n' https://burrowsapps.com/.well-known/mcp/server-card.json
curl -s -X POST https://burrowsapps.com/mcp -H 'Content-Type: application/json' -H 'MCP-Protocol-Version: 2026-07-28' -H 'Mcp-Method: server/discover' -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
curl -s -D - -o /dev/null https://burrowsapps.com/.well-known/agent-card.json | grep -iE '^(content-type|access-control-allow-origin|cache-control):'
curl -s -X POST https://burrowsapps.com/a2a -H 'Content-Type: application/json' -H 'A2A-Version: 1.0' -d '{"jsonrpc":"2.0","id":1,"method":"SendMessage","params":{"message":{"messageId":"m-1","role":"ROLE_USER","parts":[{"text":"What does Burrows Applications build?"}]}}}'
curl -s https://burrowsapps.com/.well-known/agent-skills/contact-burrows-applications/SKILL.md | shasum -a 256
for p in README.md LICENSE CNAME wrangler.jsonc _headers .assetsignore .gitignore tests/robots.test.ts workers/contact/index.js workers/agent-readiness/facts.ts .github/workflows/build.yml; do curl -s -o /dev/null -w "%{http_code} /$p\n" "https://burrowsapps.com/$p"; done
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' 'https://www.burrowsapps.com/privacy.html?x=1'
curl -s -D - -o /dev/null -H 'Accept: text/markdown' https://burrowsapps.com/terms.html | grep -i '^content-type:'
for i in 1 2; do curl -sI https://burrowsapps.com/ | grep -io "'nonce-[^']*'"; done
for p in privacy privacy/ terms terms/ index.html index security.txt; do curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "https://burrowsapps.com/$p?x=1"; done
```

Expected, in order: a `Link` line that includes `rel="api-catalog"`; a markdown content type, `private, no-store`, a `vary` that includes `Accept`, and a token count; a markdown content type; `text/html`; `application/linkset+json`; `{"status":"ok",...}`; `application/json`; `application/json`; a JSON-RPC result with `"resultType":"complete"`; the digest from `.well-known/agent-skills/index.json`; `404` for every repository file; `301 https://burrowsapps.com/privacy.html?x=1`; a markdown content type; two different nonces; `301` to `/privacy.html?x=1` twice, to `/terms.html?x=1` twice, to `/?x=1` twice, and to `/.well-known/security.txt?x=1`.

#### The markdown probe log

The scanner's markdown probe never reached the Worker on the old exact routes, and why is not known; the leading guess is a query string the exact route did not match. The Worker writes one line to Workers Logs for every request whose `Accept` mentions markdown or that comes from Cloudflare Browser Rendering (`cf-brapi-devtools`). The line records the method, path, query parameter names (not values), `Accept`, `cf-worker`, `Sec-Fetch-Mode`, `Sec-Fetch-Dest`, what was served, and the status. It never records an IP address, user agent, cookie, referrer, or query value. Search the logs for `"event":"probe"` around the time of a scan:

| Scanner says | Probe lines at scan time | Meaning | Follow-up |
|---|---|---|---|
| pass | a line with `served: "markdown"` | Fixed. `queryKeys` shows what the exact route missed. | Remove the probe log in a small follow-up change. |
| fail | a line with `accept` containing `text/markdown` and `served: "markdown"` | The Worker answered markdown and the scanner still saw HTML. | Compare the line's `path`, `fetchMode`, and `status` with the scan evidence; report to Cloudflare with both. |
| fail | only Browser Rendering lines whose `accept` has no `markdown` | The header does not arrive as the scanner reports it. | Fallbacks below. |
| fail | no line at all near the probe's time | The request does not run Workers on this zone. | Fallbacks below. |

Fallbacks, for the owner to choose from: the zone's "Markdown for Agents" setting (Pro plan or higher); a URL Rewrite Rule that sends `Accept: text/markdown` requests for `/` to `/index.md`; or accepting 14 of 15.

#### AI crawler policy

The policy lives only in `robots.txt`: every crawler may fetch everything, and `Content-Signal: search=yes, ai-input=yes, ai-train=yes` permits search, answer-time use, and training. To opt out of AI training, change the "AI training crawlers" group to `Disallow: /` and set `ai-train=no` on every `Content-Signal` line. The robots test expects the current policy, so update `tests/robots.test.ts` with it.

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
