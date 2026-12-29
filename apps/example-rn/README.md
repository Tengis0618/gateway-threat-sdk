# example-rn

A React Native 0.75 demo of `@sudoblessed/gateway-pay-react-native`. It asks a merchant server for a payment intent, passes the returned `clientSecret` to `authorize()`, and shows the result. The merchant server sets the price and confirms the order from the gateway's webhook; the app never does.

On iOS the wrapper hands the payment to the native `GatewayPaySDK`, so all gateway requests go through Swift. On Android it only opens `GATEWAY_WEB_CHECKOUT_URL` in the browser and then fails with `APPLE_PAY_UNAVAILABLE`; there is no native Android payment flow.

## Set up (once)

1. Install dependencies from the repository root:
   ```bash
   pnpm install
   ```
   ```bash
   pnpm build
   ```
2. From this folder, create your local configuration:
   ```bash
   cp .env.example .env.local
   ```
   ```bash
   cp ios/Secrets.example.xcconfig ios/Secrets.xcconfig
   ```
   Both files are git-ignored, so real values stay out of the repository.

   | File | Settings |
   |---|---|
   | `.env.local` | `GATEWAY_ENVIRONMENT`, `GATEWAY_BASE_URL` (HTTPS, including any path prefix), `GATEWAY_MERCHANT_URL` (the merchant server whose `POST /checkout` returns a `clientSecret`), `GATEWAY_WEB_CHECKOUT_URL` (Android only), and optionally `GATEWAY_HEADER_PREFIX` |
   | `ios/Secrets.xcconfig` | `GATEWAY_MERCHANT_ID` (the `appleMerchantId` the gateway returns from `/v1/session`), `GATEWAY_BUNDLE_ID` and `GATEWAY_DEVELOPMENT_TEAM` |

   `scripts/generate-env.js` turns `.env.local` into the git-ignored `env.generated.ts` whenever you run `start`, `ios` or `typecheck`.
3. Install the pods:
   ```bash
   cd ios && pod install && cd ..
   ```
   Autolinking adds `GatewayPayReactNative`, which depends on `GatewayPaySDK` from `packages/pay-ios`. Run `pod install` again after creating or changing `ios/Secrets.xcconfig`.

## Run

```bash
pnpm start
```

```bash
pnpm ios
```

To try it locally, run the mock gateway and the merchant demo as described in [Developer-Doc.md](../../Developer-Doc.md) section 9. The same limits as the native example apply: the simulator's Apple Pay token has empty `paymentData`, so the SDK fails with `VALIDATION_FAILED`, and a real payment needs a device with a sandbox tester account and a gateway that can process sandbox tokens.

## Dependencies

React Native 0.75's development tooling has known advisories. None of it ships in `@sudoblessed/gateway-pay-react-native`; the accepted exceptions and the plan to upgrade are in [docs/security/DEPENDENCIES.md](../../docs/security/DEPENDENCIES.md). Don't expose the Metro dev server to an untrusted network.

More detail is in [Developer-Doc.md](../../Developer-Doc.md) section 11.
