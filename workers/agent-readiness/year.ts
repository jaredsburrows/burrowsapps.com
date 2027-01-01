// Writes the current year (UTC) into the footer, so it also shows without
// JavaScript. Never moves the year back.

const YEAR = /(<span id="year">)(\d{4})(?=<\/span>)/;

export function htmlWithYear(html: string, now: number): string {
  const current = new Date(now).getUTCFullYear();
  return html.replace(YEAR, (match, open: string, written: string) => (current > Number(written) ? `${open}${current}` : match));
}

// A HEAD answer, a 304, and anything that is not HTML are returned as they
// are. The body keeps its length, so a Content-Length stays correct.
export async function withYear(request: Request, response: Response, now: number): Promise<Response> {
  if (request.method === "HEAD" || response.body === null) return response;
  if (!/^text\/html\s*(?:;|$)/i.test(response.headers.get("Content-Type") ?? "")) return response;
  return new Response(htmlWithYear(await response.text(), now), response);
}
