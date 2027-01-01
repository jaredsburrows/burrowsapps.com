// Company facts for the API and the MCP and A2A endpoints. index.md and SKILL.md
// repeat them; facts.test.ts compares them.

export const COMPANY = {
  name: "Burrows Applications",
  tagline: "Software, built with care.",
  description: "Burrows Applications specializes in mobile-first development: native apps for Android and iOS, Kotlin Multiplatform for cross-platform, and modern websites when a product needs a home on the web.",
  founder: "Jared Burrows",
  location: "Based in the United States, working remotely with clients across the US.",
  areaServed: "United States",
  website: "https://burrowsapps.com/",
  privacyPolicy: "https://burrowsapps.com/privacy.html",
} as const;

// The same names, descriptions, and groups as the homepage cards.
export const SERVICES = [
  { id: "ios", category: "Mobile apps", name: "iOS app development", description: "Native iOS apps in Swift and SwiftUI, from the first screen through App Store release and the updates after it." },
  { id: "android", category: "Mobile apps", name: "Android app development", description: "Native Android apps in Kotlin and Jetpack Compose, from the first screen through Google Play release and the updates after it." },
  { id: "kotlin-multiplatform", category: "Mobile apps", name: "Kotlin Multiplatform (KMP): iOS, Android, and web from one codebase", description: "One Kotlin Multiplatform codebase for Android, iOS, and the web, sharing business logic, networking, storage, and the UI where it fits." },
  { id: "platform-migration", category: "Mobile apps", name: "iOS to Android and Android to iOS migration", description: "Bring an Android app to iOS, or an iOS app to Android, as a native app that keeps the features and behavior its users already know." },
  { id: "web", category: "Web and AI", name: "Websites, end to end", description: "A fast, accessible website taken from a blank page to a live domain: design, build, hosting, and launch." },
  { id: "seo", category: "Web and AI", name: "SEO for Google, Bing, and Yandex", description: "An audit and fixes for how a site is crawled, indexed, and shown by Google, Bing, and Yandex: metadata, structured data, sitemaps, speed, and content." },
  { id: "ai-integration", category: "Web and AI", name: "AI integration for existing websites", description: "AI features such as chat, smarter search, and content tools, added to a website that already exists without rebuilding it." },
  { id: "code-modernization", category: "Existing code", name: "Codebase modernization and Java to Kotlin migration", description: "Bring an aging codebase up to date: Java to Kotlin, outdated libraries and build tooling replaced, and tests added so the next change is safer." },
  { id: "security-analysis", category: "Existing code", name: "Mobile app and website security analysis", description: "A review of a mobile app or website for security weaknesses, from how data is stored and sent to dependencies and server headers, with a written list of findings and fixes." },
] as const;

export const SERVICE_CATEGORIES: readonly string[] = [...new Set(SERVICES.map(({ category }) => category))];

export const CONTACT = {
  form: "https://burrowsapps.com/#contact",
  formFields: { name: { maxLength: 200 }, email: { maxLength: 254 }, message: { maxLength: 4800 } },
  email: "contact@burrowsapps.com",
  linkedin: "https://linkedin.com/company/burrows-applications",
  x: "https://x.com/burrowsapps",
  developers: "https://burrowsapps.com/auth.md",
} as const;

export function contactOptions(): Record<string, unknown> {
  return { ...CONTACT };
}
