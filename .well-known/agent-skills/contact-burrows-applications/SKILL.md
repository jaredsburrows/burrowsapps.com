---
name: contact-burrows-applications
description: Explains what Burrows Applications offers (iOS, Android, and Kotlin Multiplatform apps, app migration, websites end to end, SEO, AI integration, codebase modernization, and security analysis) and how to send the company a project inquiry. Use when someone wants to hire, contact, or learn about Burrows Applications.
---

# Contact Burrows Applications

## What Burrows Applications does

Burrows Applications is a software development company founded by Jared Burrows. Based in the United States, working remotely with clients across the US. It specializes in mobile-first development. Its services:

Mobile apps:

- iOS app development
- Android app development
- Kotlin Multiplatform (KMP): iOS, Android, and web from one codebase
- iOS to Android and Android to iOS migration

Web and AI:

- Websites, end to end
- SEO for Google, Bing, and Yandex
- AI integration for existing websites

Existing code:

- Codebase modernization and Java to Kotlin migration
- Mobile app and website security analysis

Website: https://burrowsapps.com/

## How to get in touch

1. Contact form at https://burrowsapps.com/#contact. `name`, `email`, and `message` are required; the rest are optional:
   - `name`: the sender's name, up to 200 characters
   - `email`: the address a reply should go to, up to 254 characters
   - `message`: what the sender wants to discuss, up to 4,800 characters
   - `projectType`, `platform`, `timeline`: one of the choices the form lists for each
2. Email: contact@burrowsapps.com
3. LinkedIn: https://linkedin.com/company/burrows-applications
4. X / Twitter: https://x.com/burrowsapps

### If you are running in the user's browser

On https://burrowsapps.com/ the page registers a WebMCP tool named `send_contact_message` that takes the same fields and lists the choices in its input schema. Calling it fills in the contact form, brings the form into view, and returns `awaiting_confirmation`. It does not send the message: ask the user to review the form and press "Send message". Only the user can send it.

### If you are not in a browser

- To read facts: `GET https://burrowsapps.com/api/v1/company` and `GET https://burrowsapps.com/api/v1/services` return JSON, and the MCP server at https://burrowsapps.com/mcp and the A2A agent at https://burrowsapps.com/a2a offer the same facts. None needs a credential. Details: https://burrowsapps.com/developers.md
- To send a message: draft it with the user, then have them send it to contact@burrowsapps.com or through the form.
- Do not post to `/api/contact`. It is the contact form's backend, meant only for the form on burrowsapps.com, and it is protected by bot checks and rate limits.

## What a useful message includes

- Who is asking and how to reach them
- What they need (a new app, a migration, a website, SEO, AI features for a site, a security review, or a modernization) and for which platforms
- Timeline and any constraints that matter

## Related

- Privacy policy: https://burrowsapps.com/privacy.html
- Security reports: https://burrowsapps.com/.well-known/security.txt
