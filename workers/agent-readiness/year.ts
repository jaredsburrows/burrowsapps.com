// Writes the current year into the footer of every HTML page the Worker
// returns, so crawlers and visitors without JavaScript see it too. The year in
// the HTML files is the fallback for when the Worker fails; as in
// static/js/year.js, which does the same in the browser, it only moves forward.
// The year is the one in UTC.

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
