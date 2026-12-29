# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Every package (`@sudoblessed/gateway-pay-core`, `-web`, `-react-native` and `-server`, and `GatewayPaySDK`) shares one version number.

## [0.1.1] - 2026-12-29

The JavaScript packages are now on the npm registry, under new names. The API is unchanged.

### Changed

- **Breaking: the JavaScript packages are renamed**, because npm only lets a scope's owner publish under it. Replace `@gateway/pay-` with `@sudoblessed/gateway-pay-` in your dependencies and imports:

  | 0.1.0 | 0.1.1 |
  |---|---|
  | `@gateway/pay-core` | `@sudoblessed/gateway-pay-core` |
  | `@gateway/pay-web` | `@sudoblessed/gateway-pay-web` |
  | `@gateway/pay-server` | `@sudoblessed/gateway-pay-server` |
  | `@gateway/pay-react-native` | `@sudoblessed/gateway-pay-react-native` |

- Install with `npm install <package>` instead of tarball URLs; `gateway-pay-core` is installed automatically.
- `GatewayPaySDK` for iOS keeps its name and has no code changes besides its version number.

### Added

- A README for each npm package, and repository links in their manifests.

### Known limitations

- As in 0.1.0: no real payment has been made with this release, and it isn't certified with any payment processor. `GatewayPaySDK` isn't on CocoaPods trunk.

## [0.1.0] - 2026-12-23

The first public release: a reference implementation of Apple Pay through a payment gateway, with the security controls in [docs/security/THREAT-MODEL.md](docs/security/THREAT-MODEL.md). Installed from the GitHub release; see the [User Guide](Merchant-Doc.md#2-installation).

### Added

- **Payment intents.** The merchant server creates an intent with a fixed amount and gets a single-use `clientSecret`, bound to one origin and valid for 15 minutes. Clients exchange it for a 10-minute session; no client SDK takes an API key or an amount, and `POST /v1/payments` carries only the Apple Pay token.
- **`@gateway/pay-server`** for Node: `GatewayServerClient` (`createPaymentIntent`, `retrievePaymentIntent`, `retrievePayment`) and `signWebhookPayload` / `verifyWebhook` (HMAC-SHA-256, 5-minute tolerance, secret rotation).
- **Web two-step flow:** `preparePayment()` before the click, `authorize()` inside it, so the Apple Pay sheet opens under Safari's user-gesture rule.
- **Shared contract:** requests and gateway responses are validated against one set of rules in TypeScript and Swift, with cases in `fixtures/contract/cases.json` that both test suites run. A response for another intent or from the other environment fails closed.
- **Replay protection and recovery:** idempotency keys bound to the request body, one payment per session, each Apple Pay transaction accepted once, and a `GET /v1/session/payment` lookup when a response is lost (`PAYMENT_STATUS_UNKNOWN` if it can't be found).
- **Transport rules:** HTTPS-only base URLs (plain HTTP only for loopback), and merchant validation only against Apple's hosts.
- **Mock gateway** (`apps/mock-gateway`) implementing the contract, with test helpers and a browser Apple Pay simulator, and a **merchant demo** server.
- **Installation from the repository:** a root `Package.swift` for Swift Package Manager and a root `GatewayPaySDK.podspec` for CocoaPods.
- **CI:** lint, typecheck and tests on Node 22 and 24, Swift tests and an iOS build, CodeQL, dependency review, a `pnpm audit` gate for published packages, gitleaks, an identifier check and Dependabot, with every action pinned to a commit SHA.
- **Tests:** property tests (fast-check and seeded Swift), source-hygiene tests that fail if SDK code logs or persists data, and a check that every threat names tests that exist.
- **Documentation:** README, User Guide, Developer Guide, security policy, architecture, threat model, gateway requirements and dependency policy.

### Changed

- Vendor-neutral configuration: no gateway host, merchant ID or header names are built in. `baseUrl` / `baseURL` are required, and `headerPrefix` sets the identification headers (default `X-Pay`).
- Only `AUTHORIZED` and `CAPTURED` complete the Apple Pay sheet with success; `PENDING`, `DECLINED` and `FAILED` fail the sheet and still return the response.
- Amounts are formatted with each currency's ISO 4217 exponent instead of assuming two decimal places.
- `pay-core` uses zod 4. Every array in a gateway response has a maximum length.
- One version, `0.1.0`, across all packages, both podspecs and both SDKs' version headers.
- Node.js 22.12 or newer is required.

### Security

- Session tokens are kept in memory only, credentials are redacted from error messages, and iOS logs contain only status, method, path and request ID.
- A malformed iOS Apple Pay token is rejected instead of being sent with default values.
- A second `authorize()` while one is running fails with `PAYMENT_IN_PROGRESS` instead of overwriting the first.
- Dependency advisories triaged: none remain in the published packages' runtime dependencies. Accepted exceptions for development tooling, re-checked before release, are listed in [DEPENDENCIES.md](docs/security/DEPENDENCIES.md).

### Known limitations

- **No real payment has been made with this release.** It has been tested against the included mock gateway, with a simulated Apple Pay sheet on the web and a stubbed network in the Swift tests. The real Apple Pay sheet, Apple's merchant validation, decryption of a real token and a live gateway are untested. Make a sandbox payment on a real iPhone or a verified domain before relying on it; see [Testing](Merchant-Doc.md#10-testing).
- It is not certified with any payment processor.
- Android has no native payment flow; React Native falls back to the web checkout.
- The packages aren't on the npm registry or CocoaPods trunk.

[0.1.1]: https://github.com/Tengis0618/gateway-threat-sdk/releases/tag/v0.1.1
[0.1.0]: https://github.com/Tengis0618/gateway-threat-sdk/releases/tag/v0.1.0
