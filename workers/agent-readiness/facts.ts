// The company facts, one source for the public API and the MCP tools. The same
// facts are written out in index.md and the agent skill; facts.test.ts ties
// them together.

export const COMPANY = {
  name: "Burrows Applications",
  tagline: "Software, built with care.",
  description: "Burrows Applications specializes in mobile-first development: native apps for Android and iOS, Kotlin Multiplatform for cross-platform, and modern websites when a product needs a home on the web.",
  founder: "Jared Burrows",
  website: "https://burrowsapps.com/",
  privacyPolicy: "https://burrowsapps.com/privacy.html",
} as const;

// Each name is the heading of its card on the homepage, and each description
// is the card's paragraph, so the API and the page say the same thing.
export const SERVICES = [
  { id: "ios", name: "iOS app development", description: "Native iOS apps in Swift and SwiftUI, from the first screen through App Store release and the updates after it." },
  { id: "android", name: "Android app development", description: "Native Android apps in Kotlin and Jetpack Compose, from the first screen through Google Play release and the updates after it." },
  { id: "kotlin-multiplatform", name: "Kotlin Multiplatform (KMP): iOS, Android, and web from one codebase", description: "One Kotlin Multiplatform codebase for Android, iOS, and the web, sharing business logic, networking, storage, and the UI where it fits." },
  { id: "platform-migration", name: "iOS to Android and Android to iOS migration", description: "Bring an Android app to iOS, or an iOS app to Android, as a native app that keeps the features and behavior its users already know." },
  { id: "web", name: "Websites, end to end", description: "A fast, accessible website taken from a blank page to a live domain: design, build, hosting, and launch." },
  { id: "seo", name: "SEO for Google, Bing, and Yandex", description: "An audit and fixes for how a site is crawled, indexed, and shown by Google, Bing, and Yandex: metadata, structured data, sitemaps, speed, and content." },
  { id: "ai-integration", name: "AI integration for existing websites", description: "AI features such as chat, smarter search, and content tools, added to a website that already exists without rebuilding it." },
  { id: "code-modernization", name: "Codebase modernization and Java to Kotlin migration", description: "Bring an aging codebase up to date: Java to Kotlin, outdated libraries and build tooling replaced, and tests added so the next change is safer." },
  { id: "security-analysis", name: "Mobile app and website security analysis", description: "A review of a mobile app or website for security weaknesses, from how data is stored and sent to dependencies and server headers, with a written list of findings and fixes." },
] as const;

export const CONTACT = {
  form: "https://burrowsapps.com/#contact",
  formFields: { name: { maxLength: 200 }, email: { maxLength: 254 }, message: { maxLength: 5000 } },
  email: "contact@burrowsapps.com",
  linkedin: "https://linkedin.com/company/burrows-applications",
  x: "https://x.com/burrowsapps",
  developers: "https://burrowsapps.com/developers.md",
} as const;

export function contactOptions(): Record<string, unknown> {
  return { ...CONTACT };
}
