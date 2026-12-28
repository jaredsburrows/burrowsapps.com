# One Kotlin codebase for Android, iOS, and web.

With Kotlin Multiplatform (KMP), the rules, networking, and storage of an app are written once and used on every platform. The screens can be shared as well, or stay fully native. How much to share is the main decision, and it can differ from one part of the app to the next.

## How much to share

- **The logic only.** Calculations, validation, networking with Ktor, and a database with SQLDelight are written once. Android gets Jetpack Compose screens and iOS gets SwiftUI screens on top, so each app looks and feels like its platform.
- **The logic and the screens.** Compose Multiplatform draws the same interface on Android and iOS. There is one set of screens to write and change. The trade is that it draws them itself instead of using Apple's controls, so scrolling, text fields, and accessibility on iOS deserve extra testing.
- **A mix.** Shared screens for settings and forms, native ones where the platform matters most, such as a map or a camera view.

The web is the least mature of the three. Shared logic can run there, but as of December 2026 Compose Multiplatform for the web is still in Beta, so I would usually build web screens as ordinary web pages.

## What stays separate

Two apps still means two store listings, two reviews, and two sets of signing keys. Notifications, background work, purchases, and permissions work differently on each side, so shared code calls a small piece written for each platform. The iOS app is still built with Xcode on a Mac. Sharing code removes the work of writing the same rule twice and the bugs that appear when the two copies disagree. It does not remove testing on both.

## When it fits

- You need Android and iOS, and new features should arrive on both together.
- Prices, schedules, or offline sync have rules that must match on every platform.
- You have an Android app in Kotlin and want an iPhone version without starting over.
- The people who will maintain it know Kotlin.

## When I would suggest something else

- One platform is enough. A plain [Android](https://burrowsapps.com/services/android-app-development.html) or [iOS](https://burrowsapps.com/services/ios-app-development.html) app has fewer moving parts.
- Most of the app is a feature that only one platform has. Little would be left to share.
- The web part is mainly pages to read and find in a search engine. A [regular website](https://burrowsapps.com/services/website-development.html) loads with less code and is easier for search engines to read than an app drawn in the browser.

## Starting from an app you have

An Android app is often a good start, because its Kotlin can move into a shared module one feature at a time while the app keeps working. Code that depends on Android or is still in Java has to be untangled or converted first, since Java does not compile for iOS. On the iOS side, the shared module arrives as a framework that Swift code calls, so it can be added to an existing iPhone app too.

## How it goes

1. **Describe it.** Which platforms, which come first, and what code exists today.
2. **Decide what to share.** I go through the features with you, mark each one shared or native, and put that in the scope and the quote.
3. **One feature on every platform.** I build one small feature the whole way through before the rest, because build and tooling problems show up there. You try it on each device.
4. **Release and hand over.** Each platform launches when it is ready. You get the code, with notes on how to build every target.

## Related services

- [Android app development](https://burrowsapps.com/services/android-app-development.html)
- [iOS app development](https://burrowsapps.com/services/ios-app-development.html)
- [Java to Kotlin migration](https://burrowsapps.com/#service-code-modernization), when the shared code starts out as Java

## Not sure how much to share?

Tell me which platforms you need and what you already have, and I will tell you what I would share and what I would not.

[Start a project](https://burrowsapps.com/#contact)

I usually reply within one business day. Based in the United States, working remotely with clients across the US.
