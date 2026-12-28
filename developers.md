# Burrows Applications for developers and agents.

Machine-readable ways to learn what Burrows Applications does and to get in touch. Everything here is served from https://burrowsapps.com/.

I built these to put the protocols to work on a real site. For the same thing on your own site, see [AI integration](https://burrowsapps.com/services/ai-integration.html).

## Public API (no authentication)

Base URL: `https://burrowsapps.com/api/v1`. Read-only JSON, `GET` and `HEAD` only, CORS enabled.

| Endpoint | Returns |
|---|---|
| `GET /api/v1` | An index of the endpoints below |
| `GET /api/v1/company` | Company profile, services, and contact options |
| `GET /api/v1/services` | The services the company offers, each with its category |
| `GET /api/v1/status` | Health check: `"status": "ok"` with the API version and the time |
| `GET /api/v1/openapi.json` | OpenAPI 3.1 description of this API |

From a terminal:

```sh
curl -s https://burrowsapps.com/api/v1/company
```

From JavaScript, in a page on any site or on a server:

```js
const response = await fetch("https://burrowsapps.com/api/v1/services");
const { services } = await response.json();

for (const service of services) {
  console.log(`${service.category}: ${service.name}`);
}
```

API catalog (RFC 9727): [https://burrowsapps.com/.well-known/api-catalog](https://burrowsapps.com/.well-known/api-catalog)

## MCP server (no authentication)

Endpoint: `https://burrowsapps.com/mcp`. Streamable HTTP, `POST` only, JSON responses, stateless.

Protocol versions: `2026-07-28`, and `2025-11-25` and `2025-06-18` through the `initialize` handshake.

Server card: [https://burrowsapps.com/mcp/server-card](https://burrowsapps.com/mcp/server-card)

Tools, all read-only and without arguments: `get_company_profile`, `list_services`, `get_contact_options`.

An app that can add a remote MCP server needs only the endpoint. To call a tool by hand with protocol version `2025-11-25`:

```sh
curl -s https://burrowsapps.com/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2025-11-25' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_services"}}'
```

Version `2026-07-28` has no handshake. Each request names its version and method in headers, and repeats the version in the body:

```sh
curl -s https://burrowsapps.com/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/list' \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/list",
    "params": {
      "_meta": {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {}
      }
    }
  }'
```

## A2A agent (no authentication)

Endpoint: `https://burrowsapps.com/a2a`. A2A protocol `1.0`, JSON-RPC binding, `POST` only, stateless. Send the `A2A-Version: 1.0` header.

Agent Card: [https://burrowsapps.com/.well-known/agent-card.json](https://burrowsapps.com/.well-known/agent-card.json)

Skills: `company-profile`, `services`, `contact-options`. `SendMessage` answers with a message, never a task; pick a skill with `metadata.skillId` or ask in plain words. No streaming, no push notifications.

```sh
curl -s https://burrowsapps.com/a2a \
  -H 'Content-Type: application/json' \
  -H 'A2A-Version: 1.0' \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "SendMessage",
    "params": {
      "message": {
        "messageId": "m-1",
        "role": "ROLE_USER",
        "parts": [{ "text": "What does Burrows Applications build?" }]
      }
    }
  }'
```

The reply has two parts: the answer as text and the same facts as JSON. The agent picks from fixed answers by keyword, so it does not generate text.

## WebMCP tool (in the browser)

Agents in a browser: the homepage registers a WebMCP tool named `send_contact_message`. It fills in the contact form and returns `awaiting_confirmation`; the message is sent only when the person presses "Send message".

It takes a name, an email address, and a message, and optionally the three choices the form offers:

```json
{
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "message": "I would like an Android app for my shop.",
  "projectType": "Mobile app",
  "platform": "Android",
  "timeline": "Within 3 months"
}
```

When something is wrong with the input, the status is `invalid` and `errors` names each field to fix.

## No login

Nothing here needs a credential, and none is offered. The contact form's endpoint, `/api/contact`, is meant only for the form on burrowsapps.com and is protected by bot checks and rate limits. To send a message, use the form or email.

## Limits

Public API, MCP, and A2A: 60 requests a minute for each IP address. A `429` response carries `Retry-After`.

## Other ways to get in touch

- Contact form: [https://burrowsapps.com/#contact](https://burrowsapps.com/#contact)
- Email: [contact@burrowsapps.com](mailto:contact@burrowsapps.com)

Privacy policy: [https://burrowsapps.com/privacy.html](https://burrowsapps.com/privacy.html)

Terms of use: [https://burrowsapps.com/terms.html](https://burrowsapps.com/terms.html)
