# Phase 2-4 Implementation Guide

> **Historical record.** This is the plan the v0.1 release was built from, kept for context. Steps 2.0 to 4.4 are complete; Step 4.5 publishes the release. For how things work now, see [Developer-Doc.md](../../Developer-Doc.md) and [docs/security/](../security/).

How to take this repository from its current baseline to the v0.1 release. Phase 1 is complete: its output is in [docs/security/](../security/), and threat IDs (T1-T15) and requirement IDs (G1-G27) below refer to those documents.

## Ground rules

- **This repository is public.** Every commit is visible, and deleting one later doesn't undo that.
- **Real values never enter git.** Gateway URLs, merchant IDs, team IDs and API keys stay in git-ignored `.env.local` and `Secrets.xcconfig` files. Tests use `example.com` hosts and clearly fake keys.
- **One branch and pull request per step.** For example, `fix/2.0-quick-fixes`. Merge to `main` only when that step's "Done when" list passes.
- **Every step updates the threat model.** Change the threat's status in [THREAT-MODEL.md](../security/THREAT-MODEL.md) in the same pull request.
- **Contract changes go in both languages.** Update TypeScript and Swift together.

Before every push:

```bash
pnpm build
```

```bash
pnpm turbo run typecheck test
```

```bash
gitleaks git . --config .gitleaks.toml --redact
```

From `packages/pay-ios`:

```bash
swift test
```

## Before you start

| Task | Why |
|---|---|
| Confirm in writing that you own this code or may publish it | The repository is already public, so settle this first. Make it private if the answer isn't clear yet |
| Rotate the sandbox API key (done) | It was exposed in a working session, although not in git |
| Copy local config into this folder: `.env.local`, `Secrets.xcconfig`, `.certs/` | Git-ignored files aren't part of the repository |

## Phase 2: Main fixes

**Status: complete.** Each step landed on its own branch (`phase2/2.0-quick-fixes` through `phase2/2.5-transport`, then `phase2/docs`), stacked in order. T1-T13 are `Mitigated` in the threat model, each with the tests that cover it. Decisions made on the way:

- `PENDING` fails the sheet and resolves with the `PENDING` response, as suggested below.
- The web API is `preparePayment()` then `authorize()`, because Safari only opens the sheet directly inside a click.
- A merchant server helper package, `@gateway/pay-server`, was added for intents and webhooks.
- The mock also got CORS, a basic rate limit and a body size limit, so the Mock column in the gateway requirements is accurate.

Work through the steps in order. Step 2.0 doesn't depend on the new payment model, so it comes first.

### Step 2.0: Quick fixes

Threats: T4, T5, T9, T10, T12, plus bugs found during review.

| Fix | Where |
|---|---|
| Show sheet success only for `AUTHORIZED` and `CAPTURED` (T4) | `packages/pay-web/src/GatewayPay.ts`, `ApplePayCoordinator.swift` |
| Remove the `sessionToken` console log (T5) | `GatewayPay.ts` |
| Make failure logging debug-only, with no body or sensitive headers (T9) | `HTTPClient.swift` |
| Make token parsing throw on bad data, and accept raw `Data` so it can be tested (T10) | `ApplePayToken.swift` |
| Reject a second `authorize()` while one is active (T12) | `GatewayPay.ts`, `ApplePayCoordinator.swift` |
| Move the status mapping into a pure function so it can be tested | Both SDKs |
| Add `requiredBillingContactFields` and `requiredShippingContactFields` to the schema, because `validate()` strips them today | `packages/core/src/validation/schemas.ts` |
| Bind `fetch` to `globalThis`; an unbound call normally throws in browsers | `packages/core/src/http/client.ts` |
| Map `jcb` to `JCB` and remove the `jsc` typo | `packages/pay-web/src/applepay/request.ts` |
| Remove the example's diagnostic `fetch` wrapper after the binding fix | `apps/example-web/src/main.ts` |

**Decision needed:** how `PENDING` appears to the customer. The threat model suggests failing the sheet and returning a distinct SDK result.

**Done when:** each fix has a test, and T4, T5, T9, T10 and T12 are marked `Mitigated`.

### Step 2.1: Secure authentication and the mock gateway

Threats: T1, T2, T3. Requirements: G1-G5, G19, G21, G26.

1. Create `apps/mock-gateway`, a Hono service that tests can call in-process with `app.request()`. It reuses the zod schemas from `@gateway/pay-core`.
2. Add its safety limits first, following [ADR 0003](../security/adr/0003-mock-gateway-scope.md): it refuses to start with `NODE_ENV=production`, makes no calls to Apple, stores data in memory only, and accepts only fake tokens that carry a mock marker.
3. Implement the routes:

| Route | Caller | Purpose |
|---|---|---|
| `POST /v1/payment-intents` | Merchant server, with secret key | Fixes amount, currency, reference and origin; returns `clientSecret` |
| `POST /v1/session` | SDK | Exchanges `clientSecret` for a session |
| `POST /v1/validate-merchant` | Web SDK | Checks the Apple host and domain, then returns a stub |
| `POST /v1/payments` | SDK | Runs all intent, replay and idempotency checks |
| `GET /v1/payments/:id` | Merchant server | Returns the real status |
| Signed webhook | Mock to merchant | Confirms the result, using HMAC-SHA-256 |

4. Replace `apiKey` with `clientSecret` in all three SDKs and remove `amount` from what clients send. The amount shown in the sheet comes from the gateway.
5. Add a small merchant server demo that creates intents and receives webhooks.
6. Update the example apps and [Merchant-Doc.md](../../Merchant-Doc.md).

**Done when:** no SDK accepts an API key, the examples run against the mock, and tampered-amount, reused-secret, expired-secret and wrong-origin tests pass.

### Step 2.2: Request validation

Threats: T11, T13. Requirements: G7, G8.

- Add zod response schemas in core, and matching decoding checks in Swift.
- Reject expired sessions and environment mismatches.
- Add size limits for `metadata`, and check that line items add up to the total.
- Add Swift request validation.
- Replace the fixed `/ 100` with a currency exponent table.
- Create shared JSON fixtures that both test suites read.

**Done when:** malformed responses fail closed, and TypeScript and Swift pass the same fixtures.

### Step 2.3: Token handling

Threats: T5, T9, T10. Requirement: G14.

- Hold tokens and secrets in memory only.
- Enforce `expiresAt` before using a session.
- Add one redaction helper for TypeScript and one for Swift.
- Ban `console.log` in SDK source with a lint rule.

**Done when:** tests capture log output and confirm that no token or secret appears.

### Step 2.4: Replay protection

Threat: T8. Requirements: G15-G18.

- Bind each idempotency key to a payload hash in the mock.
- Return `409` for the same key with a different payload.
- Return the original result for the same key and payload.
- Make intents and session tokens single-use.
- Reject a repeated Apple `transactionId`.
- After a timeout, have the SDK check `GET /v1/payments/:id` before reporting a result.
- Add a test-only fault switch that saves a payment, then drops the connection.

**Done when:** replay tests pass, and a timeout resolves to the real payment status.

### Step 2.5: TLS and transport

Threats: T6, T7. Requirements: G9, G10, G22, G24.

- Reject non-HTTPS `baseUrl` values, except loopback addresses during development.
- Reject non-Apple `validationURL` hosts in the SDK, and allowlist them in the mock.
- Take the validation domain from the merchant's registered list, not client input.
- Add TLS 1.2+ and HSTS settings to the mock when TLS is on.
- Add CSP guidance to the merchant guide.

Certificate pinning stays out of v0.1, as [ADR 0002](../security/adr/0002-no-certificate-pinning.md) explains.

**Done when:** T6 and T7 tests pass on TypeScript and Swift.

## Phase 3: Tests and CI

### Step 3.1: Fix lint

**Status: done**, merged to `main` with Phase 2.

Add an ESLint flat config to `packages/core` that uses `tooling/eslint/index.js`, and add `eslint`, `@eslint/js` and `typescript-eslint` as dependencies. Add `lint` scripts to the other packages.

### Step 3.2: Complete the security tests

**Status: done**, merged to `main`: fast-check property tests in `packages/core/src/__tests__/properties.test.ts`, seeded randomized Swift tests in `PropertyTests.swift`, and `pnpm check:threat-model`, which fails if a threat isn't traced to existing tests. The Playwright browser test is left optional; see the note below the table.

Every threat needs a passing test or a documented reason it can't have one.

| Layer | Proves | Tools |
|---|---|---|
| Attack requests to the mock | The server rejects tampering and replay | Vitest, `app.request()` |
| SDK with fake responses | The SDK fails safely | Vitest, Jest, fake `fetch` and `ApplePaySession`; XCTest with `URLProtocol` |
| SDK against the running mock | The parts work together over HTTP | Vitest, or Playwright with a stubbed `ApplePaySession` |
| Repo and pipeline | No leaks or known-vulnerable dependencies | gitleaks, `pnpm audit`, CodeQL |

Add `fast-check` property tests for amount conversion and validation.

A Playwright test in WebKit would add a real browser engine, real CORS and the example page's own wiring, but no real Apple Pay sheet, since the simulator would still stand in for it. Add it when the example page becomes part of what you ship or demo publicly, as a single smoke test run in CI.

### Step 3.3: Add CI

**Status: done**, merged to `main`. The workflows, the repository settings they need, and how to run each check locally are in [docs/ci.md](../ci.md). The settings in its "Setup" section have to be done by hand on GitHub.

Pin every action to a commit SHA and set minimal `permissions`.

| Workflow | Runs |
|---|---|
| `ci.yml` | Lint, typecheck, test and build on Ubuntu |
| `ios.yml` | `swift test` and an iOS build on macOS |
| `secret-scan.yml` | gitleaks (already exists) |
| `identifier-check.yml` | Checks for banned identifiers, reading the list from a CI secret |
| `codeql.yml` | JavaScript/TypeScript and Swift |
| `dependency-review.yml` | Blocks pull requests that add vulnerable dependencies |

Also add `.github/dependabot.yml` for npm and GitHub Actions.

**Never commit the identifier list.** It would publish the names it's meant to keep out.

### Step 3.4: Triage dependencies

**Status: done**, merged to `main`. The triage, the changes and the accepted exceptions are in [docs/security/DEPENDENCIES.md](../security/DEPENDENCIES.md). In short: `pay-core` moved to zod 4 to fix the only advisory in a published package, the tooling moved to vitest 4 and TypeScript 6 with in-major overrides for the rest, the React Native toolchain is an accepted exception until its own upgrade, and `pnpm check:audit` gates published packages in the new `Dependency audit` workflow. T14 is `Mitigated`.

1. Run `pnpm audit --prod` and `pnpm audit`.
2. Separate what ships in packages from example and development tooling.
3. Upgrade what you can, and record any justified exceptions in `docs/security/`.
4. Align the `typescript` version across packages, because `pay-web` is on 6.x.
5. Add a CI gate for high and critical advisories in production dependencies.

**Phase 3 is done when:** all workflows pass on `main`, and every threat links to a test or a documented residual risk.

## Phase 4: Finish and release v0.1

The clean snapshot is already done, so this phase needs no history rewrite. It only needs a final check.

### Step 4.1: Tidy the code

**Status: done**, merged to `main`.

- Set one version number everywhere. Done: `0.1.0` in the four packages, both podspecs and both SDKs' version headers (`SDK_VERSION` in core, `SDKInfo.version` in Swift); `version.test.ts` fails if they drift.
- Fix the podspecs. Done: homepage and source point to this repository, the author is a GitHub noreply address, both use `v<version>` tags, and the React Native pod requires the matching `GatewayPaySDK` version.
- `Retry.swift` is now used and `MerchantValidator.swift` was removed in Phase 2. Nothing left to do.
- Remove the unused `NativeModule` import in `packages/pay-react-native/src/index.ts`. Nothing left to do: the file imports `NativeModules`, which it uses, and lint passes.
- Raise the Node floor. Done: `>=22.12.0`, since Node 20 is past end of life; tsup targets `node22` and `@types/node` is on 22.
- Update the outdated `apps/example-ios/README.md` and `apps/example-rn/README.md`. Done: both describe the current setup (XcodeGen and SwiftPM for iOS, the shipped `ios/` folder for React Native) and the payment-intent flow.

### Step 4.2: Write the public docs

**Status: done**, merged to `main`. `README.md`, `SECURITY.md` and `CHANGELOG.md` are new; `Merchant-Doc.md` is now the User Guide (installation from the GitHub release with npm, Swift Package Manager or CocoaPods, a quick start, platform guides and a reference); `Developer-Doc.md` gained a Releasing section. To make those installation steps work, the repository root now has a `Package.swift` and the `GatewayPaySDK.podspec`, both pointing at `packages/pay-ios/Sources`.

| File | Contents |
|---|---|
| `README.md` | What this is, a quick start with the mock gateway, the architecture diagram, usage examples for each platform, and a clear note that it is a reference and not certified for production |
| `SECURITY.md` | How to report a vulnerability, supported versions, and links to the security docs |
| `CHANGELOG.md` | The v0.1.0 entry |
| `Developer-Doc.md`, `Merchant-Doc.md` | Updated for the payment intent model |
| `docs/security/*` | Final threat statuses and residual risks |

This guide moved to `docs/history/` at the end of Step 4.4.

### Step 4.3: Configure GitHub

**Status: done.** The settings, including the rulesets for `main` and release tags, are described in [docs/ci.md](../ci.md).

- Protect `main`: require pull requests and passing checks.
- Turn on secret scanning with push protection.
- Turn on private vulnerability reporting.
- Turn on Dependabot alerts.

### Step 4.4: Release check

**Status: done**, except the real payment, which v0.1 ships without. On a fresh clone of `main` at `a8fa2b6`: the README quick start ran from nothing to an `AUTHORIZED` payment confirmed by the signed webhook, with no README changes needed; `gitleaks git` found no leaks in the 28 commits; every check on `main` passed, including `No banned identifiers`. T15 is now `Mitigated`, so all 15 threats are. Accepted advisories were re-triaged in DEPENDENCIES.md, and fixable ones were overridden. The maintainer confirmed permission to publish. No real payment has been made, and the changelog, README and User Guide say so.

Run this on a fresh clone:

- [x] Written permission to publish is confirmed
- [x] `pnpm install --frozen-lockfile`, `pnpm build`, typecheck, tests, `swift test` and the iOS build all pass (in CI on `a8fa2b6`)
- [x] `gitleaks git .` is clean across the full history
- [x] The identifier check is clean across all commits and files
- [x] The README quick start works from nothing
- [ ] A real payment passes on a device or verified domain, using a gateway that can process sandbox tokens. **Not done for v0.1.**
- [x] Every threat is `Mitigated` or `Accepted`, with the reason recorded

### Step 4.5: Publish

Follow [Developer-Doc.md §15](../../Developer-Doc.md#15-releasing): date the changelog entry, tag `v0.1.0`, and create a GitHub Release with the changelog entry and the four `pnpm pack` tarballs attached, because the User Guide installs the npm packages from there. Publishing to the npm registry or CocoaPods trunk is out of scope for v0.1.

## What the mock can't prove

Passing tests against the mock shows how the SDK behaves. It doesn't show that any real gateway is secure. The real Apple Pay sheet, merchant validation and token decryption all need Apple's systems: use an iPhone with a sandbox tester account, and Safari on a verified domain. Any real gateway must meet [GATEWAY-REQUIREMENTS.md](../security/GATEWAY-REQUIREMENTS.md).
