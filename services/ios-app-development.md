# iOS apps in Swift and SwiftUI.

I build native iOS apps and take them through App Store release and the updates after it. Apple reviews every version before people can download it, so I plan for that review from the first conversation.

## What I build

- **The interface in SwiftUI.** It brings the system's own controls, gestures, and text sizes with it. Where SwiftUI does not cover something, UIKit fills the gap in the same app.
- **Device features.** Notifications, the camera, photos, and location. iOS asks the person before an app sends notifications, uses the camera or location, or reads the photo library. Picking a photo with the system picker needs no permission.
- **Accessibility.** Labels that VoiceOver can read, text that grows with Dynamic Type, and colors that hold up in light and dark appearance.
- **Data on the phone and from your server.** Passwords and tokens go in the Keychain, not in a plain file.

## What App Store review looks at

Review is where a finished app can still get stuck. These points come up while we agree on the scope, not on the day of the upload:

- **A complete app.** No placeholder screens and no crashes. If there is a login, the reviewer needs an account that works.
- **Account deletion.** An app that lets people create an account has to let them delete it from inside the app.
- **Payments.** Digital content and features generally go through Apple's in-app purchase, although apps in the US store may also link to other ways to pay. Physical goods and services do not use in-app purchase.
- **Privacy.** A privacy policy, and answers in App Store Connect about what the app collects. They have to match what the app does, including any library inside it.

I cannot promise what Apple decides. When a version is turned down, Apple names the reason, and the next step is to fix it or answer it and submit again.

## A good fit when

- your users carry iPhones and a website in a wrapper will not do
- you have an Android app and people keep asking for the iPhone one
- you have an idea and a sketch, and want to know what a first version should leave out

## What to have ready

- **An Apple Developer Program membership in your name,** so the app belongs to your account. It is a paid membership. A company enrolls with a D-U-N-S number, which can take a while to get, so this is worth starting first.
- **Designs, if they exist.** Sketches or screenshots of apps you like are useful too.
- **A decision about iPad.** An iPhone app can run on an iPad, but a layout made for the larger screen is extra work and belongs in the scope.

## How it goes

1. **Describe it.** What the app is for, what it connects to, and when you need it.
2. **Scope and quote.** A written list of what the first version does and does not do, with a quote before the work starts.
3. **Test on your iPhone.** I send builds through TestFlight, Apple's app for trying versions before release.
4. **Submit and hand over.** I prepare the upload, help with the listing and the review, and hand over the Xcode project with what you need to run it.

## After the release

A new major version of iOS arrives each fall, and Apple moves up the tools that uploads must be built with. An app that nobody touches will slowly stop fitting, so I can also take on the updates.

## Related services

- [Android app development](https://burrowsapps.com/services/android-app-development.html), for the rest of your users
- [Kotlin Multiplatform](https://burrowsapps.com/services/kotlin-multiplatform.html), to share code with an Android app and keep SwiftUI screens
- [Android to iOS migration](https://burrowsapps.com/#service-platform-migration), to bring an Android app over as a native one
- [Security analysis](https://burrowsapps.com/#service-security-analysis), for an app that is already in the store

## Planning an iPhone app?

Send me what you have: a sentence, a sketch, or a link to the app you want on iOS.

[Start a project](https://burrowsapps.com/#contact)

I usually reply within one business day. Based in the United States, working remotely with clients across the US.
