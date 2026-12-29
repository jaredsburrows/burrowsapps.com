// Every HTML page of the site, and the ones that are legal texts or describe one service. A page added
// to the site goes here; tests/pages.test.ts fails until this list equals the
// .html files in PUBLISHED_FILES.
export const LEGAL_PAGES = ["privacy.html", "terms.html"] as const;
export const SERVICE_PAGES = [
  "services/android-app-development.html",
  "services/ios-app-development.html",
  "services/kotlin-multiplatform.html",
  "services/website-development.html",
  "services/ai-integration.html",
] as const;
// The pages held to the homepage's rules on claims, spelling, and vendor names.
export const CONTENT_PAGES = [...SERVICE_PAGES, "developers.html"] as const;
export const HTML_PAGES = ["index.html", ...CONTENT_PAGES, ...LEGAL_PAGES, "404.html"] as const;
