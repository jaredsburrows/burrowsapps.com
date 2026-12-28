# Add AI to the website you already have.

I add AI features to existing websites without rebuilding them: chat, smarter search, and tools for the people who write the content. I can also make a site easier for AI assistants to use. This site does that, and you can try it.

## Features for your visitors and your team

- **Chat that answers from your own pages.** It looks up the relevant parts of your site first, answers from those, and links to them. When the answer is not there, it should say so and offer a way to reach a person.
- **Search by meaning.** A visitor who types "money back" can find the refund page, even if that page never uses those words.
- **Content tools.** First drafts, summaries, tags, or image descriptions, prepared inside your editing process. A person approves them before they are published.

## Ready for assistants: this site as the example

People also ask assistants to visit websites for them. An assistant does better with a clear interface than with a page it has to guess at. This site offers four, all public and with no login:

- **A JSON API.** [Company facts and services](https://burrowsapps.com/api/v1) for any program to read.
- **An MCP server.** Tools that assistants can call over the Model Context Protocol. [Its server card](https://burrowsapps.com/mcp/server-card) lists them.
- **An A2A agent.** It answers other agents over the Agent2Agent protocol. [Its card](https://burrowsapps.com/.well-known/agent-card.json) says what it can answer.
- **A WebMCP tool on the [contact form](https://burrowsapps.com/#contact).** In a browser with WebMCP turned on, an assistant can fill in the form. It cannot send it: the person reads the message and presses the button.

The API, the MCP server, and the A2A agent return fixed facts chosen by simple rules, not generated text. That is deliberate: when the facts are known, a language model adds cost and a chance of error. The [developer documentation](https://burrowsapps.com/developers.html) covers all four.

## How it joins your site

The new part usually runs as a small service beside the site you have, and your pages call it. Your content system, design, and addresses stay as they are. The key for the AI provider stays on the server, because anything in the browser can be copied. If the service is down, the rest of the site still works.

## What can go wrong, and what I do about it

- **Wrong answers.** A language model can be wrong and sound certain. Answers show where they came from, and topics such as legal or medical advice can be kept out.
- **Hidden instructions.** Text on a page or in a message can try to steer the model. So it gets access only to what the feature needs, and a person confirms anything that sends, buys, or deletes.
- **Cost.** AI providers charge by use, so each visitor gets a limit and the account gets a spending cap where the provider offers one.
- **Privacy.** What visitors type goes to the provider. We decide first what may be sent and what is stored, and your privacy policy needs to say so.

## Who it is for

Sites with a lot of content, where the same questions keep reaching your inbox or search returns nothing useful. If a clearer page or ordinary search would solve it, I will say that instead. It is easier to run and it gives the same answer each time.

## How it goes

1. **Describe it.** What people ask today, where the answers are, and what the site runs on.
2. **Collect real questions.** We write down questions with the answers you would accept. They define the scope, and the quote follows from it.
3. **Try it privately.** I build a version that only you can see and run those questions through it. We repeat that when the wording or the model changes.
4. **Launch and hand over.** It goes live with its limits in place. You get the code, the accounts, and a way to switch the feature off.

## Related services

- [Website development](https://burrowsapps.com/services/website-development.html), if the site itself needs work first
- [SEO](https://burrowsapps.com/#service-seo), so search engines can read the same content
- [Website security analysis](https://burrowsapps.com/#service-security-analysis), for a site that already has a chat or an API

## Have a site in mind?

Send me its address and the question your visitors ask most.

[Start a project](https://burrowsapps.com/#contact)

I usually reply within one business day. Based in the United States, working remotely with clients across the US.
