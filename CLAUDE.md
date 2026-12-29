# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Gateway Pay SDK: client SDKs for taking Apple Pay payments through a payment gateway, for web, iOS and React Native. [Developer-Doc.md](Developer-Doc.md) has full per-package setup and a troubleshooting table; [Merchant-Doc.md](Merchant-Doc.md) is the User Guide for installing and using the packages.

## Commands

pnpm 9 + Turborepo workspace (Node >= 22.12). Run from the repo root unless noted. There is no root `test` or `typecheck` script.

```bash
pnpm install
pnpm build                                   # all packages; pay-core builds first
pnpm turbo run test                          # all JS tests
pnpm turbo run typecheck
pnpm --filter @sudoblessed/gateway-pay-web... build      # one package plus its dependencies
```

Single test, per package (`core` and `pay-web` use vitest; `pay-react-native` uses jest):

```bash
pnpm --filter @sudoblessed/gateway-pay-core exec vitest run src/http/__tests__/retry.test.ts -t "<name>"
pnpm --filter @sudoblessed/gateway-pay-web exec vitest run src/__tests__/GatewayPay.test.ts -t "<name>"
pnpm --filter @sudoblessed/gateway-pay-react-native exec jest src/__tests__/index.test.ts -t "<name>"
```

Swift SDK, from `packages/pay-ios`. `swift build` and `swift test` compile for the **macOS host**, not iOS, so macOS-only PassKit requirements stay behind `#if os(macOS)`:

```bash
swift test
swift test --filter RetryTests
xcodebuild -scheme GatewayPaySDK -destination 'generic/platform=iOS Simulator' build   # what apps actually use
```

Example apps need local setup (mkcert certificates, local gateway config, XcodeGen, signing), covered in Developer-Doc.md sections 9-11. `apps/example-ios/ExampleApp.xcodeproj` is generated: edit `project.yml` and re-run `xcodegen generate`.

Lint: `pnpm lint` (type-aware, `typescript-eslint` strict). The shared config is the `@gateway/eslint-config` workspace package in `tooling/eslint`; each package's `eslint.config.js` calls `createConfig(<package dir>)`. `no-console` is an error in SDK packages; the mock gateway and merchant demo pass `allowConsole: true`. Lint one package with `pnpm --filter @sudoblessed/gateway-pay-web lint`.

## Architecture

### Payment flow

Clients never hold an API key or set an amount:

1. The merchant server calls `POST /v1/payment-intents` with its secret key (`@sudoblessed/gateway-pay-server`) and gets a single-use `clientSecret` bound to one origin and a fixed amount.
2. The SDK exchanges it at `POST /v1/session` for a short-lived session token and the intent's amount (`MerchantSession.intent`).
3. `POST /v1/validate-merchant` (**web only**; PassKit handles validation on iOS) and `POST /v1/payments` (body `{token}` only) use the session token.
4. The gateway sends a signed webhook; merchants fulfil from that or `GET /v1/payments/:id`, never from the SDK's result.

Web is two calls: `preparePayment({ clientSecret })` before the click, then `authorize(prepared)` from the click. `authorize()` must create the `ApplePaySession` before any `await` (Safari's user-gesture rule). Entry points are `packages/pay-web/src/GatewayPay.ts` and `packages/pay-ios/Sources/GatewayPaySDK/GatewayPaySDK.swift` → `ApplePay/ApplePayCoordinator.swift` → `ApplePay/PaymentSubmitter.swift`.

No gateway host is built in. `baseUrl` (web, React Native, pay-server) and `baseURL` (iOS) are required, must be HTTPS (plain HTTP only for loopback), and include any path prefix such as `/sdk/applepay`. `headerPrefix` sets the prefix of the two identification headers (default `X-Pay`).

`apps/mock-gateway` is the reference gateway for tests and local demos. `docs/security/` holds the threat model; each threat (T1-T15) names the tests that cover it, so update its status when you change a control.

Example apps read gateway URLs, merchant IDs, bundle IDs and team IDs from git-ignored local config: `.env.local` (web and React Native JS) and `Secrets.xcconfig` (iOS and React Native native). Keep real values there, never in tracked files. `apps/example-rn/env.generated.ts` is generated from `.env.local`.

### Packages and the two parallel implementations

- `packages/core` (`@sudoblessed/gateway-pay-core`): TypeScript types, `GatewayError`/`ErrorCode`, zod schemas with `validate()`, and `HttpClient`.
- `packages/pay-web`: depends on core and does not re-export it, so consumers import types from `@sudoblessed/gateway-pay-core`.
- `packages/pay-react-native`: a thin JS wrapper that re-exports core. It validates with core's schema, then delegates to the native module on iOS, so **its HTTP goes through Swift, not `HttpClient`**. On Android it only opens `webCheckoutUrl`. The bridge is `ios/GatewayPayModule.{swift,m}`, which depends on the `GatewayPaySDK` pod.
- `packages/pay-ios` (`GatewayPaySDK`): a standalone native implementation that shares no code with core.
- `packages/pay-server` (`@sudoblessed/gateway-pay-server`): Node helpers for merchant servers: intents, payment lookups, webhook signing and verification.
- `apps/mock-gateway`: Hono mock gateway, `testing` helpers (`inProcessFetch`, `dropResponseAfterCommit`) and a browser Apple Pay `simulator`. `apps/merchant-demo` is a small merchant server built on pay-server.

**Any change to the API contract must be made in both TypeScript and Swift**: models, error codes and status mapping, validation, headers and endpoints. `fixtures/contract/cases.json` is run by both test suites (`contract.test.ts`, `ContractTests`), so add a case there with the change. The only intended difference: iOS sends an extra `X-Sdk-Version` header.

### Behaviours that aren't obvious from one file

- Amounts are integer minor units in the currency's ISO 4217 exponent (`formatMinorUnits` in core, `CurrencyFormat` in Swift); never divide by 100.
- Both SDKs retry network errors and timeouts with the `Idempotency-Key` fixed before the retry loop (`HttpClient.request`, `HTTPClient.send`), so a retry can't charge twice. If every attempt loses its connection, they call `GET /v1/session/payment` before reporting a result. Keep both behaviours.
- Gateway responses are validated before use (`validateResponse` with the schemas in core; `validate` methods in `Validation/ContractValidation.swift`). A payment for another intent, or a session from the other environment, fails closed.
- Only `AUTHORIZED` and `CAPTURED` complete the Apple Pay sheet with success; `PENDING`, `DECLINED` and `FAILED` fail the sheet but still resolve with the response.
- SDK source must not log or persist anything: `source-hygiene.test.ts` and `SourceHygieneTests` fail the build otherwise. Swift logs go through an injectable `LogSink` with status, method, path and request ID only.
- Property tests: `packages/core/src/__tests__/properties.test.ts` (fast-check) and `PropertyTests.swift` (seeded). When a property fails, fast-check prints the counterexample; fix the code or narrow the generator, never just the expectation.
- `pnpm check:threat-model` keeps `docs/security/THREAT-MODEL.md` honest: run it after renaming or removing a test it names.
- `pnpm check:audit` (after `pnpm install`) fails on a high or critical advisory in a published package's runtime dependencies. Accepted exceptions for tooling and the example apps are in `docs/security/DEPENDENCIES.md`; update it when you add an override or accept an advisory.
- `pay-core` uses zod 4: `z.url()`, `z.uuid()`, `z.iso.datetime()`, `z.record(key, value)`, and `error.issues` (not `errors`). Give every array schema a `.max()`, in Swift too.
- `pay-react-native` jest maps `@sudoblessed/gateway-pay-core` to its source, so those tests don't need core built. `pay-web` tests, the mock gateway and `example-*` resolve built output.
- Apps install the Swift SDK through the root `Package.swift` and `GatewayPaySDK.podspec`, which point at `packages/pay-ios/Sources`; `packages/pay-ios/Package.swift` is the one with the tests. Keep the two `Package.swift` files in step.
- One version across every package, both podspecs and both SDKs' version headers; `version.test.ts` enforces it. The release steps are in Developer-Doc.md §15.
- tsup builds use `tsconfig.tsup.json` because the regular `tsconfig.json` is composite. They set `"ignoreDeprecations": "6.0"` because tsup passes `baseUrl` to the TypeScript 6 declaration build; `apps/mock-gateway` sets it in `tsup.config.ts`.

## Conventions

- CI is described in `docs/ci.md`. Pin every action to a full commit SHA with the version in a comment (`scripts/check-pinned-actions.sh` enforces it), start workflows from `permissions: contents: read`, and never commit the identifier denylist; it lives only in the `IDENTIFIER_DENYLIST` secret.

- Only use dependency releases that are at least 14 days old. Check the publish date when upgrading by hand, and pin exactly if a range would resolve to something newer. Fix transitive advisories with in-major `pnpm.overrides` in the root `package.json`.
- Test credentials must not look like real provider keys (gitleaks flags `sk_live_…`); use values such as `fake-credential-…`. Run `gitleaks protect --staged --config .gitleaks.toml --redact` before committing.
- TypeScript is strict with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`. Pass optional fields with a conditional spread, `...(x !== undefined && { x })`, never as `undefined`.
- `dist/` and `lib/` are git-ignored build outputs. Run `pnpm build` after a fresh install, because `pay-web` tests and the example apps use the built packages.
- A full payment can't complete on `localhost` (the merchant session is bound to the verified domain) or on the iOS simulator (its token has empty `paymentData`). Use a verified domain or a real device to exercise those paths end to end.
