// Every HTML page of the site, and the ones that are legal texts. A page added
// to the site goes here; tests/pages.test.ts fails until this list equals the
// .html files in PUBLISHED_FILES.
export const HTML_PAGES = ["index.html", "privacy.html", "terms.html", "404.html"] as const;
export const LEGAL_PAGES = ["privacy.html", "terms.html"] as const;
