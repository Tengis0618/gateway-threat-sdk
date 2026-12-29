# Gateway Pay SDK — User Guide

How to install the Gateway Pay SDK packages and use them to accept Apple Pay through your payment gateway: on your **server**, on the **web**, in a **native iOS app** and in a **React Native app**.

This guide is for developers using the packages. To build or change the SDK itself, see [Developer-Doc.md](Developer-Doc.md); for the security design, see [docs/security/](docs/security/).

> **Status: v0.1.1, a reference implementation.** It has not been certified for production payments. The JavaScript packages are on the npm registry; the Swift SDK installs from this repository with Swift Package Manager or CocoaPods.

## Contents

1. [Overview](#1-overview)
2. [Installation](#2-installation)
3. [Quick start](#3-quick-start)
4. [Before you go further](#4-before-you-go-further)
5. [Server guide — `@sudoblessed/gateway-pay-server`](#5-server-guide--sudoblessedgateway-pay-server)
6. [Web guide — `@sudoblessed/gateway-pay-web`](#6-web-guide--sudoblessedgateway-pay-web)
7. [iOS guide — `GatewayPaySDK`](#7-ios-guide--gatewaypaysdk)
8. [React Native guide — `@sudoblessed/gateway-pay-react-native`](#8-react-native-guide--sudoblessedgateway-pay-react-native)
9. [Reference](#9-reference)
10. [Testing](#10-testing)
11. [Go-live checklist](#11-go-live-checklist)
12. [Limitations and support](#12-limitations-and-support)

---

## 1. Overview

### How a payment works

Your server decides what the customer pays; the browser or app never does. Your server creates a **payment intent** with a fixed amount and gets back a single-use `clientSecret`. The client SDK exchanges that for a short-lived session, shows the Apple Pay sheet and sends the encrypted token to the gateway. Your server then confirms the result from a signed webhook.

```
Your server ──(secret key)──► POST /v1/payment-intents   amount, currency, reference, your origin
            ◄── clientSecret (single-use, expires in 15 minutes)
Your page/app ── SDK ──► POST /v1/session              clientSecret → session token, the intent's amount
                     ──► POST /v1/validate-merchant    web only: the gateway asks Apple to validate your domain
                     ──► Apple Pay sheet → customer approves
                     ──► POST /v1/payments              encrypted token only, never an amount
Gateway ──(signed webhook)──► your server              fulfil the order here
```

Your app never handles card data. The SDK's result is for showing the customer what happened; **fulfil orders only from the webhook or a server-side lookup.**

### Which packages you need

| You are building | Install |
|---|---|
| Your server (Node.js) | `@sudoblessed/gateway-pay-server` (always: every integration needs a server that creates intents) |
| A web checkout | `@sudoblessed/gateway-pay-web` and `@sudoblessed/gateway-pay-core` |
| A native iOS app | `GatewayPaySDK` (Swift Package Manager or CocoaPods) |
| A React Native app | `@sudoblessed/gateway-pay-react-native` and `@sudoblessed/gateway-pay-core`, plus the `GatewayPaySDK` pod |

`@sudoblessed/gateway-pay-core` holds the shared types (`PaymentResponse`, `GatewayError`, `ErrorCode`) and is a dependency of the other JavaScript packages.

---

## 2. Installation

### 2.1 Requirements

| Package | Requires |
|---|---|
| `@sudoblessed/gateway-pay-server` | Node.js 22.12 or newer |
| `@sudoblessed/gateway-pay-web` | A bundler or ES modules; Safari, or another browser with Apple Pay JS, on an HTTPS page |
| `GatewayPaySDK` | iOS 15+, Xcode 16+, Swift 5.9+, a paid Apple Developer Program membership |
| `@sudoblessed/gateway-pay-react-native` | React Native 0.75+, iOS 15+ (Android falls back to a web checkout) |

### 2.2 npm packages

Server:

```bash
npm install @sudoblessed/gateway-pay-server
```

Web:

```bash
npm install @sudoblessed/gateway-pay-web
```

React Native (then follow §2.5 for the native SDK):

```bash
npm install @sudoblessed/gateway-pay-react-native
```

Each one installs `@sudoblessed/gateway-pay-core` for you. If your code imports from it directly, as the examples here do for the `PaymentResponse` type, add it as well:

```bash
npm install @sudoblessed/gateway-pay-core
```

```ts
import { GatewayPay } from "@sudoblessed/gateway-pay-web";
import type { PaymentResponse } from "@sudoblessed/gateway-pay-core";
```

`pnpm add` and `yarn add` work the same way. Keep all the packages on the same version. Each ships ES modules, CommonJS and TypeScript declarations.

**Upgrading from 0.1.0?** That release used the names `@gateway/pay-*` and was installed from tarball URLs. Uninstall those packages, install the ones above, and replace `@gateway/pay-` with `@sudoblessed/gateway-pay-` in your imports. The API is unchanged.

### 2.3 Swift Package Manager

In Xcode: **File → Add Package Dependencies…**, enter the repository URL, choose **Exact Version** `0.1.1`, and add the **GatewayPaySDK** library to your app target.

```
https://github.com/Tengis0618/gateway-threat-sdk
```

In a `Package.swift`:

```swift
dependencies: [
    .package(url: "https://github.com/Tengis0618/gateway-threat-sdk", exact: "0.1.1"),
],
targets: [
    .target(name: "MyApp", dependencies: [
        .product(name: "GatewayPaySDK", package: "gateway-threat-sdk"),
    ]),
]
```

### 2.4 CocoaPods

Add the pod from the release tag in your `Podfile`, then run `pod install`:

```ruby
pod 'GatewayPaySDK', :git => 'https://github.com/Tengis0618/gateway-threat-sdk.git', :tag => 'v0.1.1'
```

Use Swift Package Manager or CocoaPods for the SDK, not both.

### 2.5 React Native

1. Install the npm packages (§2.2).
2. The iOS bridge is autolinked. It depends on the `GatewayPaySDK` pod, which isn't on CocoaPods trunk yet, so add it to your app target in `ios/Podfile`:
   ```ruby
   pod 'GatewayPaySDK', :git => 'https://github.com/Tengis0618/gateway-threat-sdk.git', :tag => 'v0.1.1'
   ```
3. Install the pods:
   ```bash
   cd ios && pod install
   ```

The bridge requires the `GatewayPaySDK` version that matches `@sudoblessed/gateway-pay-react-native`, so keep both on the same release.

---

## 3. Quick start

The shortest path to a payment on the web. You need a gateway base URL, a secret key and a webhook secret from your gateway provider (§4). To try it without one, run the repository's mock gateway and merchant demo instead ([Developer-Doc.md §9](Developer-Doc.md#9-appsexample-web)).

**1. Your server creates an intent** and returns its `clientSecret` to the page:

```ts
import { GatewayServerClient } from "@sudoblessed/gateway-pay-server";

const gateway = new GatewayServerClient({
    baseUrl: process.env.GATEWAY_URL!,        // e.g. https://gateway.example.com/sdk/applepay
    secretKey: process.env.GATEWAY_SECRET_KEY!,
});

app.post("/checkout", async (req, res) => {
    const intent = await gateway.createPaymentIntent({
        reference: "ORDER-1001",
        total: { currency: "USD", amount: 450 },  // $4.50, from your own prices
        countryCode: "US",
        origin: "https://shop.example",
    });
    res.json({ clientSecret: intent.clientSecret });
});
```

**2. Your page prepares the payment, then authorizes it from the click:**

```ts
import { GatewayPay, loadApplePaySDK, createApplePayButton } from "@sudoblessed/gateway-pay-web";

const pay = new GatewayPay({ environment: "sandbox", baseUrl: "https://gateway.example.com/sdk/applepay" });
await loadApplePaySDK();

const { clientSecret } = await fetch("/checkout", { method: "POST" }).then((r) => r.json());
const payment = await pay.preparePayment({ clientSecret });

const button = await createApplePayButton({
    sdk: pay,
    payment,
    merchantIdentifier: "merchant.com.example.shop",
    onSuccess: (response) => console.log(response.status),   // for display only
});
if (button) document.querySelector("#pay")!.appendChild(button);
```

**3. Your server fulfils the order from the webhook:**

```ts
import { verifyWebhook } from "@sudoblessed/gateway-pay-server";
import type { PaymentResponse } from "@sudoblessed/gateway-pay-core";

app.post("/webhooks/gateway", express.raw({ type: "application/json" }), async (req, res) => {
    const event = verifyWebhook<PaymentResponse>(
        req.body.toString("utf8"), req.header("X-Pay-Signature"), process.env.GATEWAY_WEBHOOK_SECRET!,
    );
    if (event.data.status === "AUTHORIZED" || event.data.status === "CAPTURED") await fulfil(event.data.intentId);
    res.sendStatus(200);
});
```

A real payment also needs your domain verified for Apple Pay (§6.2). The guides below cover each platform in full.

---

## 4. Before you go further

Get the following from your gateway provider:

| Item | Keep it | Used for |
|---|---|---|
| Secret key | On your server only | Creating intents and reading payments |
| Webhook secret | On your server only | Verifying webhooks |
| Apple merchant ID | Anywhere | The `appleMerchantId` the gateway returns; iOS entitlement; web capability checks |
| Gateway base URL | Anywhere | One for sandbox and one for production, e.g. `https://gateway.example.com/sdk/applepay` |

Give your gateway provider every **origin** your checkout runs on (e.g. `https://shop.example`), and the URL where it should send webhooks.

Never put the secret key or webhook secret in a browser, an app, or source control. There is no key in the client SDKs: they only ever receive a `clientSecret`, which works for one payment for a few minutes.

**Amounts are integers in minor units**, in the currency's own decimal places: `450` USD is $4.50, `500` JPY is ¥500, and `1500` KWD is 1.500 KD. The SDKs convert them for Apple Pay. Never divide by 100 yourself.

**Base URLs** must use HTTPS (plain HTTP is accepted only for `localhost`) and include any path prefix, such as `/sdk/applepay`. Every SDK takes an optional `headerPrefix` if your gateway expects identification headers other than `X-Pay-…`.

---

## 5. Server guide — `@sudoblessed/gateway-pay-server`

### 5.1 Create a payment intent

Build the total from **your own prices**. Ignore any amount the browser sends.

```ts
import { GatewayServerClient } from "@sudoblessed/gateway-pay-server";

const gateway = new GatewayServerClient({
    baseUrl: process.env.GATEWAY_URL!,
    secretKey: process.env.GATEWAY_SECRET_KEY!,
});

app.post("/checkout", async (req, res) => {
    const cart = await loadCart(req.session.cartId);          // your data, your prices
    const intent = await gateway.createPaymentIntent({
        reference: cart.orderId,
        total: { currency: "USD", amount: cart.totalMinor },
        lineItems: cart.items.map((i) => ({ label: i.name, amount: i.totalMinor })), // must add up to the total
        countryCode: "US",
        origin: "https://shop.example",                       // the only origin allowed to pay it
    });
    await saveOrder(cart.orderId, { intentId: intent.id, status: "awaiting_payment" });
    res.json({ clientSecret: intent.clientSecret });
});
```

| Field | Notes |
|---|---|
| `reference` | Your order ID, 1-64 characters |
| `total` | `{ currency, amount }`: upper-case ISO 4217 code, integer minor units |
| `lineItems` | Up to 50 `{ label, amount, type? }`; their amounts must add up to `total.amount` |
| `countryCode` | Your country, upper-case ISO 3166, e.g. `US` |
| `origin` | One of the origins registered with your gateway provider |
| `description`, `metadata` | Optional. `metadata`: up to 20 keys of up to 40 characters, values up to 500 |

`GatewayServerClient` options: `baseUrl` and `secretKey` (required), `headerPrefix`, `timeoutMs`, and `fetch` (to supply your own implementation).

### 5.2 Confirm the payment from the webhook

Read the **raw** request body and verify it before parsing. Re-serialised JSON won't match the signature.

```ts
import { verifyWebhook, WebhookVerificationError } from "@sudoblessed/gateway-pay-server";
import type { PaymentResponse } from "@sudoblessed/gateway-pay-core";

app.post("/webhooks/gateway", express.raw({ type: "application/json" }), async (req, res) => {
    try {
        const event = verifyWebhook<PaymentResponse>(
            req.body.toString("utf8"),
            req.header("X-Pay-Signature"),
            process.env.GATEWAY_WEBHOOK_SECRET!,
        );
        if (event.data.status === "AUTHORIZED" || event.data.status === "CAPTURED") {
            await fulfil(event.data.intentId, event.data.id);
        }
        res.sendStatus(200);
    } catch (err) {
        if (err instanceof WebhookVerificationError) return res.sendStatus(400);
        throw err;
    }
});
```

`verifyWebhook` rejects a signature made with another secret, a changed body, and anything older than 5 minutes (`toleranceSeconds` changes this). During secret rotation it accepts any matching `v1=` signature in the header. The header is `<headerPrefix>-Signature`, so `X-Pay-Signature` by default.

### 5.3 Look up a payment

To check a payment directly, call `gateway.retrievePayment(paymentId)` or `gateway.retrievePaymentIntent(intentId)`. Use this when a webhook is late, or before letting a customer pay again after `PAYMENT_STATUS_UNKNOWN`.

---

## 6. Web guide — `@sudoblessed/gateway-pay-web`

### 6.1 Requirements

- Your checkout page is served over **HTTPS** from a domain that is **registered and verified** for Apple Pay (§6.2). `localhost` and unverified domains can't complete a real payment.
- Customers use Safari on macOS or iOS, or another browser that supports Apple Pay JS.
- Your page's origin is registered with the gateway (§4), which only answers browser requests from registered origins.

### 6.2 Domain verification (one time per domain)

Apple only lets the gateway start a payment session for domains verified under its merchant ID. Each domain and subdomain is verified separately (`shop.example` and `www.shop.example` are two domains).

1. **Request the domain association file** from your gateway provider for each domain you take payments on. It is specific to the gateway's merchant ID.
2. **Host it** at exactly:
   ```
   https://<your-domain>/.well-known/apple-developer-merchantid-domain-association
   ```
   - The file name has **no extension**.
   - Serve the content unchanged, with HTTP **200**: no redirects, no login, no IP allow-listing. Apple fetches it from the public internet.
   - A valid, publicly trusted TLS certificate is required.
3. **Check it** from outside your network:
   ```bash
   curl -i https://<your-domain>/.well-known/apple-developer-merchantid-domain-association
   ```
4. **Tell your gateway provider** the domain, so they verify it with Apple and add it to your verified domains. The gateway only validates a payment for the domain of the intent's `origin`, and only if that domain is verified.
5. **Leave the file in place.** Apple re-checks verified domains periodically.

### 6.3 Content Security Policy

If your site sets a CSP, allow:

- `script-src https://applepay.cdn-apple.com`: Apple's button script, loaded by `loadApplePaySDK()`
- `connect-src https://gateway.example.com`: your gateway host

A strict CSP matters here: any script on your checkout page can call the SDK. Keep third-party scripts off the checkout page where you can.

### 6.4 Integrate

Payment happens in two steps, because Safari only opens the Apple Pay sheet directly inside a click handler, with no network call first:

1. **Before the click**, get a `clientSecret` from your server and call `preparePayment()`.
2. **In the click handler**, call `authorize()` straight away, with no `await` before it.

```ts
import { GatewayPay, loadApplePaySDK, createApplePayButton } from "@sudoblessed/gateway-pay-web";
import type { PaymentResponse } from "@sudoblessed/gateway-pay-core";

const pay = new GatewayPay({
    environment: "sandbox",                          // "production" when live
    baseUrl: "https://gateway.example.com/sdk/applepay", // required; HTTPS only
    // domainName defaults to window.location.hostname
});

await loadApplePaySDK(); // registers Apple's <apple-pay-button> element

const { clientSecret } = await fetch("/checkout", { method: "POST" }).then((r) => r.json());
const payment = await pay.preparePayment({ clientSecret });
// payment.intent.total is the amount your server set, for display.

const button = await createApplePayButton({
    sdk: pay,
    payment,
    merchantIdentifier: "<appleMerchantId from your gateway provider>",
    style: "black",          // "black" | "white" | "white-outline"
    type: "buy",             // "buy", "check-out", "pay", "donate", …
    onSuccess: (r: PaymentResponse) => showResult(r),   // for display; fulfil from the webhook
    onCancel: () => showMessage("Payment cancelled"),
    onError: (e) => showMessage(String(e)),
});

if (button) document.querySelector("#apple-pay-container")!.appendChild(button);
else showOtherPaymentMethods();
```

With your own button:

```ts
myButton.addEventListener("click", () => {
    pay.authorize(payment).then(showResult, handleError); // no await before authorize()
});
```

`createApplePayButton()` resolves to `null` when Apple Pay isn't available, so you can show other methods instead. It also takes `locale`, and `payment` can be a function that returns the prepared payment to use at click time.

`GatewayPay` options: `environment` and `baseUrl` (required), `domainName` (defaults to the page's host) and `headerPrefix`.

`preparePayment()` options:

| Option | Notes |
|---|---|
| `clientSecret` | Required. From your server |
| `idempotencyKey` | UUID. Generated if omitted; set it to retry the same payment safely |
| `supportedNetworks` | `visa`, `mastercard`, `amex`, `discover`, `interac`, `jcb`, `unionpay`, `mada`, `elo`. Defaults to the gateway's |
| `supportedCountries` | Restrict card issuing countries |
| `requiredBillingContactFields`, `requiredShippingContactFields` | `postalAddress`, `name`, `phoneNumber`, `emailAddress` |

A prepared payment works once and expires with its session (10 minutes at most). After a payment, a cancellation or `SESSION_EXPIRED`, get a new `clientSecret` and prepare again. A second `authorize()` while one is running fails with `PAYMENT_IN_PROGRESS`.

`getApplePayCapabilities(merchantIdentifier)` returns `paymentCredentialsAvailable`, `paymentCredentialsUnavailable`, `paymentCredentialStatusUnknown` or `applePayUnsupported`; `shouldShowApplePayButton(status)` says whether to show Apple Pay.

---

## 7. iOS guide — `GatewayPaySDK`

### 7.1 Requirements

- iOS 15+, Xcode 16+.
- A paid Apple Developer Program membership (free teams can't use Apple Pay).
- Apple Pay in apps has **no domain verification**. Instead, the merchant ID must be in your app's entitlements and the gateway must hold the Payment Processing certificate for it.

### 7.2 Apple Developer setup (one time)

1. **Merchant ID.** In Certificates, Identifiers & Profiles → Identifiers → Merchant IDs, create one (e.g. `merchant.com.example.shop`), or use the one your gateway provider assigns you. It must be in the **same Apple team** that signs your app.
2. **Payment Processing certificate.** The gateway decrypts your Apple Pay tokens, so the certificate's private key stays with the gateway provider:
   1. Ask your gateway provider for a CSR (certificate signing request) for your merchant ID.
   2. In the merchant ID's page → Apple Pay Payment Processing Certificate → Create Certificate, upload that CSR.
   3. Download the issued `.cer` and send it to your gateway provider.
3. **Register the merchant ID with your gateway provider**, so `POST /v1/session` returns it as `appleMerchantId`. It must match your entitlement exactly.
4. **App ID.** On your app's identifier, enable **Apple Pay Payment Processing** and select the merchant ID.

### 7.3 Xcode setup

1. Add the SDK with Swift Package Manager (§2.3) or CocoaPods (§2.4).
2. Target → **Signing & Capabilities** → **+ Capability** → **Apple Pay**, and tick your merchant ID. This writes `com.apple.developer.in-app-payments` to your `.entitlements` file.

### 7.4 Integrate

```swift
import GatewayPaySDK

final class CheckoutModel: ObservableObject {
    @Published var status = ""

    // Throws if baseURL isn't HTTPS (plain HTTP is allowed only for localhost).
    private let sdk = try! GatewayPaySDK(
        environment: .sandbox,                    // .production when live
        baseURL: URL(string: "https://gateway.example.com/sdk/applepay")!
    )

    var canPay: Bool { GatewayPaySDK.canMakePayments() }

    func pay() async {
        let clientSecret = try await myServer.createCheckout()   // your server sets the price

        sdk.authorize(PaymentAuthorization(clientSecret: clientSecret)) { result in
            DispatchQueue.main.async {                // completion may arrive off the main thread
                switch result {
                case .success(let response):
                    self.status = response.status.rawValue      // for display; fulfil from the webhook
                case .failure(let error) where error.code == .userCancelled:
                    self.status = "Cancelled"
                case .failure(let error):
                    self.status = error.description             // "[CODE] message"
                }
            }
        }
    }
}
```

`GatewayPaySDK(environment:baseURL:headerPrefix:)` takes an optional `headerPrefix`. `PaymentAuthorization` also takes `idempotencyKey`, `supportedNetworks`, `supportedCountries`, `requiredBillingContactFields` and `requiredShippingContactFields`. Show Apple's button with `PKPaymentButton`, only when `GatewayPaySDK.canMakePayments()` is `true`. The completion handler is called exactly once.

The iOS simulator returns an empty payment token. The SDK refuses to send it and fails with `VALIDATION_FAILED`; use a real device (§10).

---

## 8. React Native guide — `@sudoblessed/gateway-pay-react-native`

### 8.1 Requirements

- React Native 0.75+, iOS 15+, installed as in §2.5.
- The same Apple Developer and Xcode setup as native iOS: §7.2 and step 2 of §7.3.
- **Android:** there is no Apple Pay. The SDK opens your `webCheckoutUrl` and rejects with `APPLE_PAY_UNAVAILABLE`; complete those payments through your web checkout.

### 8.2 Integrate

```tsx
import { GatewayPay, ErrorCode } from "@sudoblessed/gateway-pay-react-native";

const pay = new GatewayPay({
    environment: "sandbox",                                // "production" when live
    baseUrl: "https://gateway.example.com/sdk/applepay",   // required; HTTPS only
    webCheckoutUrl: "https://shop.example/checkout",       // used on Android
});

async function onPayPress() {
    if (!(await pay.canMakePayments())) return showOtherMethods();
    try {
        const { clientSecret } = await myServer.createCheckout(); // your server sets the price
        const response = await pay.authorize({ clientSecret });
        showResult(response);                                     // for display; fulfil from the webhook
    } catch (err) {
        // On iOS the error comes from the native module: an Error whose `code` is the gateway code.
        if ((err as { code?: string }).code === ErrorCode.UserCancelled) return;
        showError(err);
    }
}
```

`GatewayPay` options: `environment`, `baseUrl` and `webCheckoutUrl` (required), and `headerPrefix`. `authorize()` takes the same options as the web SDK's `preparePayment()` (§6.4).

Validation errors and the Android fallback throw a JS `GatewayError`; errors from the iOS native module are React Native `Error`s with the same `code` string, so check `code` rather than `instanceof`. The package re-exports everything from `@sudoblessed/gateway-pay-core`. Create `GatewayPay` once, for example with `useMemo`.

---

## 9. Reference

### 9.1 The payment response

| Field | Notes |
|---|---|
| `id` | Gateway payment ID |
| `intentId` | The intent it paid |
| `status` | `AUTHORIZED`, `CAPTURED`, `PENDING`, `DECLINED`, `FAILED` |
| `reference`, `total` | From the intent |
| `createdAt` | ISO timestamp |
| `authorizationCode` | When authorized |
| `declineReason` | When declined |
| `environment` | `sandbox` or `production` |

The Apple Pay sheet shows success only for `AUTHORIZED` and `CAPTURED`. A `DECLINED`, `FAILED` or `PENDING` payment closes the sheet with a failure, and `authorize()` still resolves with the response, so you can show the right message. For `PENDING`, tell the customer the payment is processing and wait for the webhook.

### 9.2 Errors

The SDKs fail with a `GatewayError` that has a `code`, a `message`, and where available `httpStatus` and `requestId` (quote `requestId` when contacting support). Messages never contain credentials. In React Native on iOS, the rejection is an `Error` with the same `code`.

| Code | Meaning | What to do |
|---|---|---|
| `USER_CANCELLED` | Customer closed the sheet | Prepare a new payment if they want to retry |
| `APPLE_PAY_UNAVAILABLE` | No Apple Pay on this device or browser, no eligible card, or (iOS) the entitlement doesn't match the merchant ID | Offer another payment method; check your setup |
| `VALIDATION_FAILED` | Invalid input, a configuration problem (for example a non-HTTPS `baseUrl`, or a sandbox SDK talking to a production gateway), or an unusable Apple Pay token | Fix what the message names |
| `UNAUTHORIZED` | The `clientSecret` or session token is unknown | Get a new `clientSecret` |
| `SESSION_EXPIRED` | The `clientSecret` or session expired | Get a new `clientSecret` and prepare again |
| `CONFLICT` | The `clientSecret`, prepared payment or session was already used, or an `idempotencyKey` was reused for a different payment | Start a new payment |
| `PAYMENT_IN_PROGRESS` | `authorize()` was called while another payment was running | Wait for the first one |
| `DECLINED` | The issuer declined (HTTP 402) | Ask for another card |
| `RATE_LIMITED` | Too many requests | Retry later |
| `NETWORK_ERROR` / `TIMEOUT` | Connectivity problem; the SDKs already retried with the same `idempotencyKey`, and the gateway has no payment for this session | Let the customer retry |
| `PAYMENT_STATUS_UNKNOWN` | The connection was lost and the SDK couldn't find out whether the payment went through | Check the order on your server (webhook or `retrievePayment`) before letting the customer pay again |
| `INTERNAL` | The gateway returned an error, or a response the SDK couldn't trust | Retry; contact your gateway provider with `requestId` if it persists |

### 9.3 Gateway requirements

The SDKs work with any gateway that implements the endpoints in §1 and the controls in [GATEWAY-REQUIREMENTS.md](docs/security/GATEWAY-REQUIREMENTS.md): payment intents bound to an origin, single-use secrets, signed webhooks, idempotency and Apple-only merchant validation. Ask your gateway provider to confirm them.

---

## 10. Testing

1. **Locally, without Apple:** run the mock gateway and merchant demo from this repository, with the web example's simulated Apple Pay sheet. See [Developer-Doc.md §9](Developer-Doc.md#9-appsexample-web).
2. **Sandbox:** use your sandbox keys, `environment: "sandbox"` and the sandbox base URL.
3. **Web:** test on your verified domain (a staging subdomain verified per §6.2), not `localhost`.
4. **iOS and React Native:** test on a **real iPhone**. Use an Apple **sandbox tester** account (App Store Connect → Users and Access → Sandbox), sign in on the device (Settings → Developer → Sandbox Apple Account), and add one of Apple's sandbox test cards to Wallet. Don't use real cards.
5. Test success, cancel, a declined card, and that your server only fulfils after the webhook.

## 11. Go-live checklist

- [ ] Production secret key and webhook secret stored as server secrets, nowhere else
- [ ] Your server builds every intent's total from its own prices
- [ ] Orders are fulfilled only from a verified webhook or `retrievePayment`, never from the client's result
- [ ] `environment` set to `production`, with the production base URL (HTTPS)
- [ ] Every checkout origin registered with your gateway provider
- [ ] **Web:** every production domain hosts the association file and is verified; CSP allows Apple's script and the gateway
- [ ] **iOS and React Native:** Payment Processing certificate delivered to your gateway provider; entitlement matches the `appleMerchantId` the production gateway returns
- [ ] Apple Pay button follows Apple's [Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/apple-pay)
- [ ] A small live transaction completed and reconciled with your gateway provider

## 12. Limitations and support

- **Reference implementation.** v0.1 has been tested against the repository's mock gateway with a simulated Apple Pay sheet. It has not yet made a payment with a real Apple Pay sheet or gateway, and it isn't certified with a payment processor. Make a sandbox payment first (§10). Review it, and your gateway, against [docs/security/](docs/security/) before taking real payments.
- **Distribution.** The JavaScript packages are on npm. The Swift SDK installs from the repository's release tags (§2); it isn't on CocoaPods trunk.
- **Android** has no native payment flow; React Native falls back to your web checkout.
- **Versions.** Only the latest 0.1.x release is supported. Changes are listed in [CHANGELOG.md](CHANGELOG.md).
- **Security issues:** report them privately as described in [SECURITY.md](SECURITY.md), not in public issues.
