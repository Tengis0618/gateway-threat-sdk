# Gateway Pay SDK

Client SDKs for accepting **Apple Pay** through a payment gateway, on the **web**, in **native iOS** apps and in **React Native** apps, plus Node helpers for the merchant's server and a mock gateway to develop against.

> **This is a reference implementation, not a certified payment product.** It shows how an Apple Pay integration can keep amounts, credentials and fulfilment on the server, and it is tested against the included mock gateway with a simulated Apple Pay sheet. It has not yet made a payment with a real Apple Pay sheet or gateway, and it has not been certified with a payment processor. Review it, and any gateway you connect it to, against [docs/security/](docs/security/) before taking real payments.

## Packages

| Package | Platform | What it does |
|---|---|---|
| [`@sudoblessed/gateway-pay-server`](packages/pay-server) | Node.js 22.12+ | Creates payment intents, looks up payments, verifies signed webhooks |
| [`@sudoblessed/gateway-pay-web`](packages/pay-web) | Browsers with Apple Pay JS | Prepares a payment and shows the Apple Pay sheet |
| [`GatewayPaySDK`](packages/pay-ios) | iOS 15+ (Swift) | Native Apple Pay with PassKit; Swift Package Manager or CocoaPods |
| [`@sudoblessed/gateway-pay-react-native`](packages/pay-react-native) | React Native 0.75+ | Wraps `GatewayPaySDK` on iOS; web checkout fallback on Android |
| [`@sudoblessed/gateway-pay-core`](packages/core) | JavaScript | Shared types, errors, validation and HTTP client used by the packages above |

## How it works

The browser or app never holds an API key and never decides the amount.

```mermaid
sequenceDiagram
    participant S as Your server<br/>(@sudoblessed/gateway-pay-server)
    participant C as Page or app<br/>(pay-web, GatewayPaySDK, pay-react-native)
    participant G as Gateway
    participant A as Apple

    S->>G: POST /v1/payment-intents (secret key, amount, origin)
    G-->>S: clientSecret (single-use, 15 minutes)
    S-->>C: clientSecret
    C->>G: POST /v1/session (clientSecret)
    G-->>C: session token + the intent's amount
    C->>G: POST /v1/validate-merchant (web only)
    G->>A: merchant validation
    C->>A: Apple Pay sheet, customer approves
    C->>G: POST /v1/payments (encrypted token only)
    G-->>C: result, for display
    G->>S: signed webhook: fulfil the order here
```

Each step is backed by a control in the [threat model](docs/security/THREAT-MODEL.md): origin-bound single-use secrets, response validation, idempotent retries, HTTPS-only transport and signed webhooks. A real gateway must meet [GATEWAY-REQUIREMENTS.md](docs/security/GATEWAY-REQUIREMENTS.md).

## Quick start: run it locally

This runs the whole flow, including signed webhooks, with the mock gateway and a simulated Apple Pay sheet, so you need no Apple account or gateway. You need Node.js 22.12+, pnpm 9 and [mkcert](https://github.com/FiloSottile/mkcert).

```bash
git clone https://github.com/Tengis0618/gateway-threat-sdk.git && cd gateway-threat-sdk
```

```bash
pnpm install && pnpm build
```

Create a local HTTPS certificate for the example page:

```bash
mkcert -install && mkdir -p apps/example-web/.certs && (cd apps/example-web/.certs && mkcert localhost 127.0.0.1 ::1)
```

Start the mock gateway (terminal 1). The secrets are throwaway values; use the same ones in terminal 2:

```bash
MOCK_BASE_PATH=/sdk/applepay MOCK_MERCHANT_SECRET_KEY=sk_mock_local_dev MOCK_WEBHOOK_SECRET=whsec_mock_local_dev MOCK_WEBHOOK_URL=http://localhost:4020/webhooks pnpm --filter @gateway/mock-gateway start
```

Start the merchant server (terminal 2):

```bash
GATEWAY_URL=http://localhost:4010/sdk/applepay GATEWAY_SECRET_KEY=sk_mock_local_dev GATEWAY_WEBHOOK_SECRET=whsec_mock_local_dev pnpm --filter @gateway/merchant-demo start
```

Start the example page (terminal 3):

```bash
cp apps/example-web/.env.example apps/example-web/.env.local && pnpm --filter example-web dev
```

Open https://localhost:5173 and press the button. The page shows the SDK's result, then the order status the merchant server recorded from the webhook.

## Using the packages

```bash
npm install @sudoblessed/gateway-pay-server   # your server
```

```bash
npm install @sudoblessed/gateway-pay-web      # a web checkout
```

```bash
npm install @sudoblessed/gateway-pay-react-native
```

For native iOS, add `https://github.com/Tengis0618/gateway-threat-sdk` in Xcode with Swift Package Manager. The [User Guide](Merchant-Doc.md) covers installation, a quick start and each platform in full. In short:

**Server**: create an intent with your own price, and return its `clientSecret`.

```ts
const intent = await gateway.createPaymentIntent({
    reference: "ORDER-1001",
    total: { currency: "USD", amount: 450 },   // integer minor units: $4.50
    countryCode: "US",
    origin: "https://shop.example",
});
```

**Web**: prepare before the click, authorize in the click.

```ts
const pay = new GatewayPay({ environment: "sandbox", baseUrl: "https://gateway.example.com/sdk/applepay" });
const payment = await pay.preparePayment({ clientSecret });
button.addEventListener("click", () => { pay.authorize(payment).then(showResult, showError); });
```

**iOS**:

```swift
let sdk = try GatewayPaySDK(environment: .sandbox, baseURL: URL(string: "https://gateway.example.com/sdk/applepay")!)
sdk.authorize(PaymentAuthorization(clientSecret: clientSecret)) { result in /* show the result */ }
```

**React Native**:

```ts
const pay = new GatewayPay({ environment: "sandbox", baseUrl: "https://gateway.example.com/sdk/applepay", webCheckoutUrl: "https://shop.example/checkout" });
const response = await pay.authorize({ clientSecret });
```

**Fulfil orders from the signed webhook** (`verifyWebhook` in `@sudoblessed/gateway-pay-server`), never from the result the page or app shows.

## Documentation

| Document | For |
|---|---|
| [Merchant-Doc.md](Merchant-Doc.md) | Using the packages: installation, quick start, platform guides, errors, go-live checklist |
| [Developer-Doc.md](Developer-Doc.md) | Working on this repository: building, testing, example apps, troubleshooting |
| [docs/security/](docs/security/) | Architecture, threat model, gateway requirements, dependency policy, design decisions |
| [docs/ci.md](docs/ci.md) | The CI workflows and repository settings |
| [SECURITY.md](SECURITY.md) | Reporting a vulnerability |
| [CHANGELOG.md](CHANGELOG.md) | Release notes |

## Repository layout

```
packages/   core, pay-web, pay-react-native, pay-ios, pay-server
apps/       mock-gateway, merchant-demo, example-web, example-ios, example-rn
fixtures/   contract cases run by both the TypeScript and Swift test suites
docs/       security design and CI
```

## License

[Apache License 2.0](LICENSE).
