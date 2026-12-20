# example-ios

A SwiftUI demo of `GatewayPaySDK`. It asks a merchant server for a payment intent, passes the returned `clientSecret` to `GatewayPaySDK.authorize`, and shows the result. The merchant server sets the price and confirms the order from the gateway's webhook; the app never does.

The Xcode project is generated from [project.yml](project.yml) by XcodeGen. It compiles `ExampleApp/` in place and links `../../packages/pay-ios` as a local Swift package, so changes to the app or the SDK show up on the next build.

## Set up (once)

From this folder, on macOS:

1. Install XcodeGen:
   ```bash
   brew install xcodegen
   ```
2. Create your local configuration:
   ```bash
   cp Secrets.example.xcconfig Secrets.xcconfig
   ```
   Fill in `Secrets.xcconfig`. It's git-ignored, so real values stay out of the repository:

   | Setting | Value |
   |---|---|
   | `GATEWAY_BASE_URL` | The gateway, including any path prefix such as `/sdk/applepay`. HTTPS, except for `localhost`. |
   | `GATEWAY_MERCHANT_URL` | The merchant server whose `POST /checkout` returns a `clientSecret`, for example `apps/merchant-demo`. |
   | `GATEWAY_HEADER_PREFIX` | Optional. Prefix of the SDK identification headers; defaults to `X-Pay`. |
   | `GATEWAY_MERCHANT_ID` | The `appleMerchantId` that the gateway returns from `/v1/session`. |
   | `GATEWAY_BUNDLE_ID`, `GATEWAY_DEVELOPMENT_TEAM` | An App ID with Apple Pay enabled and linked to that merchant ID, and its team. |

   Write URLs as `https:/$()/host`, because xcconfig treats `//` as the start of a comment. `project.yml`, `Info.plist` and the entitlements read these values, so none of them need editing.
3. Generate and open the project:
   ```bash
   xcodegen generate
   ```
   ```bash
   open ExampleApp.xcodeproj
   ```

Run `xcodegen generate` again after adding or removing files, editing `project.yml`, or changing the bundle ID, team or merchant ID.

## Run

Pick a simulator or a device and press ⌘R. When launched from Xcode, `GATEWAY_BASE_URL`, `GATEWAY_MERCHANT_URL` and `GATEWAY_HEADER_PREFIX` set under Product → Scheme → Edit Scheme → Run → Environment Variables override `Secrets.xcconfig`.

To try it locally, run the mock gateway and the merchant demo as described in [Developer-Doc.md](../../Developer-Doc.md) section 9.

## Simulator or device

- **Simulator:** the Apple Pay sheet appears with a "Simulated Instrument", but its token has empty `paymentData`. The SDK refuses to send it and fails with `VALIDATION_FAILED`. That's expected; use it to check the flow up to the sheet.
- **Device:** a real payment needs an iPhone signed in to an App Store Connect sandbox tester with an Apple sandbox test card, a merchant ID and App ID set up as above, and a gateway that can process sandbox tokens. A device can't reach `localhost` on your Mac, so point both URLs at hosts it can reach.

If `canMakePayments()` returns `false`, the merchant ID, App ID or entitlement doesn't match. The merchant ID may belong to the gateway's Apple Developer team rather than yours; in that case, ask to join that team, or create your own merchant ID and register it with the gateway.

## CocoaPods

The default setup uses Swift Package Manager: open the `.xcodeproj` and don't run `pod install`. The [Podfile](Podfile) is kept to check that `GatewayPaySDK.podspec` builds. It points at the repository root, where `GatewayPaySDK.podspec` lives, with `:path`; to use it, remove the local package from `project.yml` first, so the SDK isn't linked twice.

More detail, including troubleshooting, is in [Developer-Doc.md](../../Developer-Doc.md) section 10.
