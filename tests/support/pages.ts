// Every HTML page. Add new pages here.
export const LEGAL_PAGES = ["privacy.html", "terms.html"] as const;
export const SERVICE_PAGES = [
  "services/android-app-development.html",
  "services/ios-app-development.html",
  "services/kotlin-multiplatform.html",
  "services/website-development.html",
  "services/ai-integration.html",
] as const;
export const HTML_PAGES = ["index.html", ...SERVICE_PAGES, ...LEGAL_PAGES, "404.html"] as const;
