# Dependencies

How dependency advisories are triaged, what is gated, and the exceptions we accept. This is the record behind threat T14 in [THREAT-MODEL.md](THREAT-MODEL.md).

## What ships

Only four packages are published, and between them they have one third-party runtime dependency, `zod`, plus one package of type declarations:

| Package | Runtime dependencies |
|---|---|
| `@sudoblessed/gateway-pay-core` | `zod` |
| `@sudoblessed/gateway-pay-web` | `@sudoblessed/gateway-pay-core`; `@types/applepayjs` (type declarations only, no code) |
| `@sudoblessed/gateway-pay-react-native` | `@sudoblessed/gateway-pay-core`; `react` and `react-native` are peer dependencies the app provides |
| `@sudoblessed/gateway-pay-server` | `@sudoblessed/gateway-pay-core` |
| `GatewayPaySDK` (Swift) | none |

Everything else (the example apps, the mock gateway, the merchant demo, test runners, bundlers, linters) is development tooling. It runs on developer machines and in CI, never in a merchant's page or app.

## The gate

`pnpm check:audit` (`scripts/check-audit.mjs`) runs `pnpm audit --prod` and **fails on any high or critical advisory in a published package's runtime dependencies**. Advisories elsewhere are listed but don't fail it. It fails closed if the audit can't run or reports no dependency paths (run `pnpm install` first).

The `Dependency audit` workflow runs it on every pull request, on pushes to `main`, and daily, because new advisories appear without any code change. `dependency-review.yml` separately blocks pull requests that add a dependency with a high or critical advisory.

## Policy

- Take only releases that have been public for at least **14 days**. Dependabot's `cooldown` enforces this for its own pull requests; check the publish date when upgrading by hand, and pin exactly when a range would resolve to something newer.
- Fix advisories in published packages before release. There are no accepted exceptions for them.
- For development tooling, upgrade the parent where possible, otherwise add a `pnpm.overrides` entry in the root `package.json` that stays within the same major version. Record anything left over below.

## Triage, Step 3.4 (2026-12-14)

| | Before | After |
|---|---|---|
| `pnpm audit --prod` | 59 (2 critical, 31 high) | 39 (1 critical, 17 high) |
| `pnpm audit` (all) | 129 (5 critical, 53 high) | 60 (1 critical, 24 high) |
| In published packages' runtime dependencies | 1 high (`zod`) | **0** |

`--prod` still counts the example apps' and `tooling/eslint`'s own dependencies, which is why the gate looks only at the published packages.

What changed:

- **`zod` 3.25.76 → 4.6.7** in `pay-core`. Fixes GHSA-mrhx-c7xc-m3w5 (memory exhaustion when validating large arrays), which zod 3 will not receive. Every array in the schemas now also has a maximum length.
- **`vitest` 2 → 4.1.12.** Clears advisories in `vitest`, `vite`, `tinypool` and `@vitest/mocker`. Version 4 rather than 5 because vitest 5 needs Node 22.12.
- **`vite` 5 → 6.4.6** in `example-web`.
- **TypeScript 6.0.3 everywhere** except `example-rn` (see below). TypeScript 7 isn't supported by `typescript-eslint` yet.
- **`@hono/node-server` 1 → 2.1.11 and `hono` 4.13.23** in the mock gateway and merchant demo, checked by starting the mock gateway over HTTP and HTTPS.
- **Small tooling bumps:** `turbo` 2.11.13, `prettier` 3.10.1, `fast-check` 4.11.0, `@testing-library/dom` 10.4.2.
- **Overrides** for transitive tooling dependencies, each within its major version (more were added in Step 4.4, below): `brace-expansion`, `cross-spawn`, `js-yaml`, `nanoid`, `postcss`, `source-map-js`, `terser`, `undici`.

## Re-triage, Step 4.4 (2026-12-22)

The release check found new advisories in development tooling since Step 3.4, none in a published package. Fixed versions within the same major had been public for more than 14 days, so they were added as overrides: `baseline-browser-mapping`, `body-parser`, `brace-expansion` 2, `browserslist`, `compression`, `fast-xml-parser` 5, `joi`, `launch-editor`, `qs` and `semver` 6 and 7. They are all in React Native's CLI, dev server and build tools or in `@changesets/cli`; the JS tests, a production Metro bundle of `example-rn` and `react-native config` still pass with them.

| | Before | After |
|---|---|---|
| `pnpm audit` (all) | 33 (0 critical, 14 high) | 11 (0 critical, 2 high) |
| `pnpm audit --prod` | | 5 (0 critical, 2 high) |
| In published packages' runtime dependencies | **0** | **0** |

## Accepted exceptions

Re-checked on 2026-12-22. Each remaining fix needs a new major version of the package or of the tool that depends on it.

| Advisories | Where | Why accepted | Revisit |
|---|---|---|---|
| 2 high (`image-size` 1.2.1) | Metro 0.80, React Native 0.75's bundler and dev server, used by `apps/example-rn` | Development tooling only; the fix is in `image-size` 2. Don't expose the Metro dev server to an untrusted network. | When React Native is upgraded, as its own project |
| 1 low, 1 moderate (`fast-xml-parser` 4.5.7) | React Native 0.75's CLI (`cli-doctor`, `cli-platform-*` 14) | Development tooling only; the fix is in `fast-xml-parser` 5, which the 14.x CLI doesn't use. | With the React Native upgrade |
| 4 moderate (`glob` 7-9, `minimatch` 8) | React Native's codegen and `react-native-builder-bob`, which builds `pay-react-native` | Build-time only and given trusted patterns; the fixes are in `glob` 13 and `minimatch` 11. None of it is in the published package, which ships its compiled source and depends only on `pay-core`. | With the React Native upgrade |
| 1 low (`esbuild` 0.27.7) | `tsup`'s bundler | Build-time only; the fix is in esbuild 0.28, which `tsup` 8.5 doesn't accept. | When `tsup` allows esbuild 0.28 |
| `example-rn` stays on TypeScript 5 | `apps/example-rn` | `@react-native/typescript-config` 0.75 targets TypeScript 5. | With the React Native upgrade |

## Dependabot rules

`.github/dependabot.yml` holds back updates that need a deliberate migration; patches still come through:

- **React Native** (`react-native`, `@react-native/*`, `@react-native-community/*`, `react-native-builder-bob`): no minor or major updates.
- **TypeScript**: no major updates (`typescript-eslint` supports TypeScript < 6.1).
- **vitest**: no major updates until the Node floor is raised in Phase 4.
- **ESLint** (`eslint`, `@eslint/*`, `typescript-eslint`) are grouped so they always move together.

Dependabot runs can't read Actions secrets, so the identifier check needs `IDENTIFIER_DENYLIST` added as a Dependabot secret too; see [docs/ci.md](../ci.md).
