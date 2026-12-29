# Threat Model

Threat model for Gateway Pay SDK, read alongside [ARCHITECTURE.md](ARCHITECTURE.md), which defines the components, boundaries (B1-B6) and invariants used here.

- **Status:** Phase 2 mitigated T1-T13. Steps 3.3 and 3.4 mitigated T14. The Step 4.4 release check mitigated T15. No threat is open.
- **Method:** STRIDE applied to each trust boundary. Risk is likelihood × impact.
- **Status values:** `Open` (not addressed), `Partial`, `Mitigated`, `Accepted`. Every test named in a "Done" line exists; `pnpm check:threat-model` checks this.
- **Review:** update this document whenever an endpoint, credential or data flow changes.
- **Traceability:** `pnpm check:threat-model` (`scripts/check-threat-model.mjs`) fails if a mitigated threat names no tests, or names a test file, Swift test class or test title that doesn't exist.

## Assets

| ID | Asset | Why it matters |
|---|---|---|
| A1 | Order integrity (amount, currency, reference) | Tampering means goods for less than the agreed price |
| A2 | Merchant secret key and webhook secret | Allow acting as the merchant or forging payment confirmations |
| A3 | `clientSecret`, API key and session token | Allow starting or completing payments |
| A4 | Apple Pay token | An encrypted payment credential that must only be used once |
| A5 | Merchant identity and verified domains | Allow Apple Pay to run under a merchant's name |
| A6 | Customer contact data | Personal data |
| A7 | Payment status accuracy | Customers and merchants act on it |
| A8 | Source, dependencies and release artifacts | Compromise reaches every integrating merchant |

## Actors

| ID | Actor | Capability |
|---|---|---|
| AC1 | Malicious customer | Full control of their own browser, app and network traffic |
| AC2 | Script in the merchant page | Reads the page and SDK state, can call the SDK |
| AC3 | Network attacker | Can observe or intercept traffic where TLS is missing or misconfigured |
| AC4 | Another merchant | Holds valid credentials for a different merchant |
| AC5 | Malicious dependency or maintainer | Runs code at build time or in the page |
| AC6 | Insider or compromised CI | Can reach secrets or alter a release |

## Attack surface

| Surface | Boundary | Exposure |
|---|---|---|
| `POST /v1/session` | B2 | Public; takes a client credential |
| `POST /v1/validate-merchant` | B2, B4 | Public; takes a URL and domain, and the gateway then makes an outbound call |
| `POST /v1/payments` | B2 | Public; takes the token and session |
| `POST /v1/payment-intents` (target) | B3 | Server-to-server; takes the secret key |
| `GET /v1/payments/:id` (target) | B3 | Server-to-server; used by merchants to confirm status |
| Webhooks (target) | B3 | Inbound to the merchant server |
| SDK options (`baseUrl`, `domainName`) | B2 | Set by integrators, and reachable by any page script |
| `loadApplePaySDK()` | B5 | Loads a remote script |
| Logs: browser console and iOS unified log | B1 | Readable on the device |
| CI, dependencies, repository contents | B6 | Everything shipped or published |

## STRIDE summary

| Boundary | S | T | R | I | D | E |
|---|---|---|---|---|---|---|
| B1 Device ↔ page or app | T7 | T4 | | T5, T9 | | |
| B2 Page or app ↔ gateway | T2, T6 | T1, T11, T13 | T3 | T5, T6 | T12 | T1 |
| B3 Merchant server ↔ gateway | T3 | T3 | T3, T8 | | | |
| B4 Gateway ↔ Apple | T7 | | | | | T7 |
| B5 Third-party scripts | T14 | T14 | | T2, T5 | | |
| B6 CI and release | T14 | T14 | | T15 | | |

## Threats

Severity is the rating before mitigation. A threat with no "Residual risk" line is expected to have none once mitigated, beyond the general [residual risks](#residual-risks).

| ID | Threat | Actors | Assets | L | I | Severity | Owner | Status |
|---|---|---|---|---|---|---|---|---|
| T1 | Amount or order tampering | AC1, AC2 | A1 | High | High | Critical | Mock, SDK | Mitigated |
| T2 | API key extracted from a client | AC1, AC2 | A3 | High | High | Critical | Mock, SDK | Mitigated |
| T3 | Fulfilment based on a client-reported result | AC1 | A1, A7 | High | High | High | Merchant, Mock | Mitigated |
| T4 | Sheet shows success for an unsuccessful payment | None (logic flaw) | A7 | Medium | High | High | SDK | Mitigated |
| T5 | Session token exposed through logs | AC2 | A3 | High | Medium | High | SDK | Mitigated |
| T6 | Credentials sent to the wrong host or over plain HTTP | AC2, AC3 | A3, A4 | Medium | High | High | SDK | Mitigated |
| T7 | SSRF or domain spoofing through merchant validation | AC1, AC4 | A5 | Medium | High | High | Mock, SDK | Mitigated |
| T8 | Token or session replay, and ambiguous results after a timeout | AC1, AC3 | A1, A4, A7 | Medium | High | High | Mock, SDK | Mitigated |
| T9 | Failure details in iOS release logs | AC1 | A3, A6 | Medium | Medium | Medium | SDK | Mitigated |
| T10 | Malformed iOS token sent with silent defaults | None (logic flaw) | A4, A7 | Low | Medium | Medium | SDK | Mitigated |
| T11 | Gateway responses trusted without validation | AC3 | A7 | Low | High | Medium | SDK | Mitigated |
| T12 | Concurrent `authorize()` calls overwrite state | AC2 | A7 | Medium | Medium | Medium | SDK | Mitigated |
| T13 | Weak or inconsistent validation across platforms | AC1 | A1, A7 | Medium | Medium | Medium | SDK, Mock | Mitigated |
| T14 | Dependency or script compromise | AC5 | A3, A8 | Medium | High | Medium | Repo | Mitigated |
| T15 | Confidential data exposed in the repository | AC6 | A2, A8 | Medium | High | High | Repo | Mitigated |

### T1: Amount or order tampering

- **Attack:** a customer changes `total.amount` in the request before it reaches the gateway, or a page script does so. The body of `/v1/payments` includes the client-supplied `request`, and nothing ties it to a server-side order.
- **Mitigation:** the merchant server creates an intent, and the gateway uses the intent's amount and ignores any amount from the client (ADR 0001). The amount shown in the sheet comes from the gateway.
- **Test:** `tampered amount is rejected or ignored`.
- **Residual risk:** a merchant that creates intents from unverified client input still has this problem.
- **Done:** Step 2.1. The merchant server creates a payment intent with `@sudoblessed/gateway-pay-server`; the SDKs send no amount, and the mock charges the intent total and refuses a token for any other amount. Tests: `apps/mock-gateway/test/intents.test.ts` ("ignores any amount the client sends…", "rejects a token whose amount doesn't match…"), `sdk-web.test.ts`, `PaymentSubmitterTests`.

### T2: API key extracted from a client

- **Attack:** the key is read from the JS bundle, the app's `Info.plist`, or React Native source, then used to open sessions and generate traffic under the merchant's name.
- **Mitigation:** remove API keys from all clients and use a `clientSecret` that is short-lived, single-use, and bound to an intent and origin.
- **Test:** `SDK has no apiKey option`; `reused clientSecret rejected`; `expired clientSecret rejected`; `wrong origin rejected`.
- **Residual risk:** a `clientSecret` stolen during its short life can still be used for that one intent, but only at its fixed amount.
- **Done:** Step 2.1. No SDK accepts an API key. A single-use `clientSecret` that expires in 15 minutes and is bound to one origin is exchanged for a short-lived session token; secret keys are refused at client endpoints. Tests: `intents.test.ts` ("client credentials"), `GatewayPay.test.ts` ("keeps the session token out of JSON…").

### T3: Fulfilment based on a client-reported result

- **Attack:** a customer forges a success result to the merchant's front end, which then releases the order.
- **Mitigation:** signed webhooks with a timestamp, plus `GET /v1/payments/:id`. Merchant docs state that fulfilment must use these.
- **Test:** `forged webhook signature rejected`; `stale webhook timestamp rejected`.
- **Residual risk:** the SDK can't force a merchant to verify. This remains a documented integration requirement.
- **Done:** Step 2.1. The mock signs webhooks with HMAC-SHA-256 over the timestamp and body; `verifyWebhook` rejects forged and stale ones, and `GET /v1/payments/:id` gives the authoritative status. The merchant demo marks orders paid only from verified webhooks. Tests: `packages/pay-server/src/__tests__/webhooks.test.ts`, `apps/merchant-demo/test/merchant.test.ts`.

### T4: Sheet shows success for an unsuccessful payment

- **Flaw:** an HTTP 200 with `status: "DECLINED"`, `"FAILED"` or `"PENDING"` still completes the Apple Pay sheet as a success on web (`GatewayPay.ts`) and iOS (`ApplePayCoordinator.swift`).
- **Mitigation:** map payment status to the sheet result. Only `AUTHORIZED` and `CAPTURED` report success. The `PENDING` behaviour needs a decision: report it as failure in the sheet and surface it distinctly through the SDK result.
- **Test:** `declined, failed and pending never show sheet success`, for TS and Swift.
- **Done:** Step 2.0. Both SDKs show sheet success only for `AUTHORIZED` and `CAPTURED` (`isSuccessfulPayment`, `PaymentStatus.sheetStatus`). `PENDING` fails the sheet and resolves with the `PENDING` response. Tests: `GatewayPay.test.ts` ("completes the sheet with FAILURE…"), `PaymentStatusTests`.

### T5: Session token exposed through logs

- **Attack:** `GatewayPay.ts` prints the full session response, including `sessionToken`, with `console.log` in every build. Page scripts and error-tracking tools can capture console output.
- **Mitigation:** remove the logging and add a lint rule that bans `console.log` in SDK source.
- **Test:** `no log output contains tokens or secrets`.
- **Done:** Step 2.0 removed the session log. Test: "writes nothing to the console during a payment" in `GatewayPay.test.ts`. Step 2.3 adds a source-level check.
- **Done:** Step 2.3. `redactSecrets` (TypeScript) and `Logger.redactSecrets` (Swift) mask credentials in gateway error messages; the session token sits in a private field of `PreparedPayment`; source-hygiene tests fail the build if SDK code logs or uses browser storage, cookies, `UserDefaults` or the keychain; ESLint `no-console` is an error. Tests: `redact.test.ts`, `source-hygiene.test.ts`, `TokenHandlingTests`, `SourceHygieneTests`.
- **Done:** Step 3.2. Property tests check that every credential format is removed from surrounding text and that redaction is stable. Tests: `properties.test.ts` ("removes every credential format from surrounding text").

### T6: Credentials sent to the wrong host or over plain HTTP

- **Attack:** `baseUrl` and `baseURL` accept any URL, so a misconfiguration or page script can send credentials and tokens elsewhere, or over HTTP.
- **Mitigation:** require HTTPS and allow plain HTTP only for loopback addresses. iOS keeps App Transport Security with no exceptions.
- **Test:** `http base URL rejected`; `loopback base URL allowed`, for TS and Swift.
- **Residual risk:** a script running in the merchant's page can still call the SDK or read its memory (see T14).
- **Done:** Step 2.5. `assertSecureBaseUrl` (TypeScript, used by every HttpClient and the React Native wrapper) and `assertSecureBaseURL` (Swift, in the `GatewayPaySDK` initialiser) require HTTPS, allow plain HTTP only for loopback, and refuse credentials in the URL. A relative path is allowed only on an HTTPS or loopback page. The mock sends HSTS when serving TLS 1.2 or later. Tests: `transport.test.ts`, `TransportTests`, `GatewayPay.test.ts` ("transport"), `apps/mock-gateway/test/transport.test.ts`.
- **Done:** Step 3.2. Property tests check that any accepted base URL is HTTPS or loopback HTTP, in both languages. Tests: `properties.test.ts` ("only ever accepts a base URL that is HTTPS or loopback HTTP"), `PropertyTests`.

### T7: SSRF or domain spoofing through merchant validation

- **Attack:** `validationURL` and `domainName` come from the client. An unchecked gateway could be made to call an internal host while presenting its merchant certificate, or to request a session for a domain that isn't the merchant's.
- **Mitigation:** the gateway allowlists Apple's validation hosts and takes the domain from the merchant's registered list or the intent's origin. The SDK also rejects non-Apple hosts, as defence in depth.
- **Test:** `non-Apple validationURL rejected`; `unregistered domain rejected`.
- **Done:** Step 2.5. The web SDK refuses a `validationURL` that is not an HTTPS Apple Pay validation host (`isApplePayValidationUrl`), and the mock refuses it too. The mock takes the domain from the intent's origin, requires it to be one of the merchant's verified domains, and answers CORS only for registered origins on client routes. Tests: `transport.test.ts`, `apps/mock-gateway/test/transport.test.ts`, `GatewayPay.test.ts` ("refuses a merchant validation URL…").
- **Done:** Step 3.2. Property tests check that any accepted validation URL is an HTTPS `.apple.com` host with no port, and that every Apple pod host is accepted. Tests: `properties.test.ts` ("only ever accepts HTTPS Apple hosts as a merchant validation URL").

### T8: Token or session replay, and ambiguous results after a timeout

- **Attack:** a captured request or token is submitted again, or a client retries after a timeout when the first attempt actually succeeded.
- **Done so far:** the web SDK sends one idempotency key across retries of a request, covered by tests in `client.test.ts`.
- **Mitigation:** bind each idempotency key to a payload hash, make intents and session tokens single-use, deduplicate on Apple's `transactionId`, and add a status lookup so a timeout can resolve to a real result.
- **Test:** `replayed token rejected`; `same key with different payload returns 409`; `same key and payload returns original result`; `timeout resolves through status lookup`.
- **Residual risk:** deduplication depends on the gateway's storage being durable.
- **Done:** Step 2.4. The mock binds each Idempotency-Key to a hash of its request (409 for a different body, the original response for the same one), requires the key for payments, lets a session pay once, and accepts each Apple `transactionId` once. Both SDKs retry with one fixed key; if every attempt loses its connection, they check `GET /v1/session/payment` and report the recorded payment, the original error if there is none, or `PAYMENT_STATUS_UNKNOWN`. Tests: `apps/mock-gateway/test/replay.test.ts`, `sdk-web.test.ts` ("recovers a lost payment response…"), `GatewayPay.test.ts` ("lost connections"), `ReplayTests`.
- **Done:** Step 3.2. A property test checks that every attempt carries one Idempotency-Key, whatever number of attempts fail. Tests: `properties.test.ts` ("sends one Idempotency-Key on every attempt, however many fail").

### T9: Failure details in iOS release logs

- **Issue:** `HTTPClient.logFailure` writes headers and up to 1,000 bytes of the response body to the unified log with `privacy: .public`, in all build types. The Authorization header is redacted, but the other content isn't.
- **Mitigation:** log only in debug builds, and exclude bodies and sensitive headers. Release builds log status, path and request ID.
- **Test:** `release logging excludes body and sensitive headers`.
- **Done:** Step 2.0. Failure logs carry status, method, path and request ID only, through an injectable sink. Tests: `HTTPClientLoggingTests`.

### T10: Malformed iOS token sent with silent defaults

- **Issue:** `ApplePayToken(payment:)` uses empty strings and `.ec` when parsing fails, so an invalid token is still sent.
- **Mitigation:** make the initializer throwing, and fail the payment locally.
- **Test:** `malformed paymentData throws`; `empty paymentData throws`. The simulator produces empty tokens, so the demo flow needs a clear error for this.
- **Done:** Step 2.0. `ApplePayToken(paymentData:paymentMethod:transactionIdentifier:)` throws on empty, malformed or incomplete data, and the coordinator fails the sheet. Tests: `TokenParsingTests`.

### T11: Gateway responses trusted without validation

- **Issue:** TypeScript responses are cast with `as T`, and `environment` and `expiresAt` are ignored. A mismatched or malformed response could produce the wrong result.
- **Mitigation:** add zod response schemas in core and Decodable checks in Swift. Reject an expired session or environment mismatch. Treat a parse failure as a failure.
- **Test:** `malformed response fails closed`; `environment mismatch rejected`; `expired session rejected`.
- **Done:** Step 2.2. The web SDK checks every response with zod schemas (`merchantSessionSchema`, `paymentResponseSchema`, `merchantValidationSchema`) and Swift with matching `validate` methods. Both reject the wrong environment and a payment for another intent, and fail the sheet. Tests: `GatewayPay.test.ts` ("response validation"), `ContractTests`.
- **Done:** Step 3.2. A property test feeds arbitrary values to the response schemas and checks the SDK only ever accepts them or fails with a `GatewayError`. Tests: `properties.test.ts` ("never crashes on arbitrary gateway responses").
- **Done:** Step 3.4. Every array in a gateway response now has a maximum length in both SDKs (at most 32 supported networks of up to 32 characters, 4 merchant capabilities), so an oversized response is rejected rather than processed. Tests: `contract.test.ts` and `ContractTests` run the new oversized-array cases in `fixtures/contract/cases.json`.

### T12: Concurrent `authorize()` calls overwrite state

- **Issue:** the iOS coordinator holds one pending request and completion. A second call replaces them, so the first caller may never get a result. The web SDK has no in-flight guard.
- **Mitigation:** reject a second call while a flow is active, on all platforms.
- **Test:** `second authorize during active flow is rejected`.
- **Done:** Step 2.0. A second `authorize()` fails with `PAYMENT_IN_PROGRESS` on web and iOS until the first finishes. Tests: `GatewayPay.test.ts`, `InFlightTests`.

### T13: Weak or inconsistent validation across platforms

- **Issue:** the Swift SDK has no equivalent to core's request validation. `metadata` has no size limit, line items aren't checked against the total, the web SDK divides every amount by 100 regardless of currency, and the network map has a `jsc` typo for `jcb`.
- **Mitigation:** tighten the schemas, add Swift validation, add a currency exponent table, and share JSON contract fixtures between both test suites. The gateway validates again.
- **Test:** `TS and Swift pass the shared contract fixtures`; property-based tests for amount conversion.
- **Done:** Step 2.2. Swift now validates client input too. Shared limits: metadata (20 keys, 40-character keys, 500-character values), 50 line items that must add up to the total, credential format, and upper-case ISO codes. A currency exponent table replaces the fixed `/ 100` in both SDKs. `fixtures/contract/cases.json` is run by `contract.test.ts` and `ContractTests`. The mock revalidates and limits bodies to 64 KB.
- **Done:** Step 3.2. Property tests cover amount formatting for every safe integer and currency (exact round trip, no floating point), the line-item total rule and the clientSecret format; seeded randomized Swift tests check the same rules. Tests: `properties.test.ts` ("formats every safe integer exactly…", "accepts line items exactly when they add up to the total"), `PropertyTests`.

### T14: Dependency or script compromise

- **Issue:** `pnpm audit` reported 41 advisories for production dependencies and 106 in total at the time of writing. These haven't been triaged, and some may only affect example or dev tooling. `loadApplePaySDK()` loads Apple's script from its CDN with no integrity hash.
- **Mitigation:** triage advisories, then add Dependabot, dependency review, a `pnpm audit` gate, CodeQL, and actions pinned to commit SHAs. Merchant docs include CSP guidance.
- **Test:** CI fails on production high or critical advisories, and on actions not pinned to a commit SHA.
- **Residual risk (Accepted):** the script from Apple can't be pinned with SRI because Apple may update it at the same URL. A compromised dependency or injected script in a merchant's page can reach anything the SDK holds there.
- **Done:** Step 3.3. Every workflow action is pinned to a commit SHA, enforced by `scripts/check-pinned-actions.sh` in CI; `dependency-review.yml` blocks pull requests that add high or critical advisories; Dependabot proposes updates after a 14-day cooldown; CodeQL scans JavaScript/TypeScript and Swift. Tests: `scripts/check-pinned-actions.sh` in the Repository checks job.
- **Done:** Step 3.4. Advisories triaged in [DEPENDENCIES.md](DEPENDENCIES.md): the one in a published package (`zod`, GHSA-mrhx-c7xc-m3w5) is fixed by moving `pay-core` to zod 4, and the rest are in development tooling, fixed by upgrades and overrides or recorded as accepted exceptions. Tests: `pnpm check:audit` (`scripts/check-audit.mjs`) fails on any high or critical advisory in a published package's runtime dependencies, in the `Dependency audit` workflow on every pull request and daily; it was checked to fail on the old zod 3 lockfile.
- **Done:** Step 4.4. Re-triaged before release: new tooling advisories were fixed with in-major overrides and the rest recorded in [DEPENDENCIES.md](DEPENDENCIES.md); none are in a published package. Tests: `pnpm check:audit`.

### T15: Confidential data exposed in the repository

- **Issue:** the source and history contain environment-specific identifiers and internal diagnostics, as well as committed `node_modules`. Scans found no private keys or live key patterns.
- **Mitigation:** publish a cleaned snapshot as a new repository with a fresh root commit. Scan it with gitleaks plus a private denylist before release.
- **Test:** the scans must pass on a fresh clone of the release snapshot.
- **Done:** Step 3.3. `secret-scan.yml` runs gitleaks over the full history, and `identifier-check.yml` checks tracked files, every commit and every commit message against a list kept only in the `IDENTIFIER_DENYLIST` secret. Tests: `scripts/check-identifiers.sh` and gitleaks in CI, on every push and pull request.
- **Done:** Step 4.1. The podspecs no longer carry a personal email address; the author is a GitHub noreply address. Tests: the identifier check covers the podspecs with every other tracked file.
- **Done:** Step 4.4, the release check on a fresh clone of `main` at `a8fa2b6` (28 commits): `gitleaks git` found no leaks in the full history, `No banned identifiers` passed on that commit, every commit author is a GitHub noreply address, and the README quick start ran from the clone without any local files. Tests: the same two scans, which keep running on every push.

## Controls already in place

| Control | Evidence |
|---|---|
| No App Transport Security exceptions on iOS | `Info.plist` review |
| Example dev proxy verifies TLS | `apps/example-web/vite.config.ts` |
| One idempotency key across web retries | `packages/core/src/http/client.ts` and its tests |
| Retries limited to network errors and timeouts | `packages/core/src/http/client.ts` |
| Authorization header redacted in iOS logs | `Logger.redact` |
| Card data handled only by Apple Pay and the gateway | The SDKs only forward the encrypted token |

## Residual risks

| Risk | Why it remains | Treatment |
|---|---|---|
| Compromised merchant page | Any script on the page runs with the SDK's access | Accepted; CSP guidance and short-lived credentials limit the damage |
| Compromised customer device | Outside this project's control | Accepted; Apple Pay protects card data separately |
| Apple's hosted script | Required for the official button, and can't be pinned | Accepted; merchants may use CSS styling instead |
| A merchant skips server verification | The SDK can't enforce it | Documented as a go-live requirement |
| A real gateway differs from the mock | The mock only shows the expected behaviour | Real gateways must meet [GATEWAY-REQUIREMENTS.md](GATEWAY-REQUIREMENTS.md) |
| No real Apple Pay decryption in tests | The mock uses a fake token format | Manual testing on a device |
