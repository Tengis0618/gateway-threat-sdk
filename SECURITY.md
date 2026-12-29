# Security Policy

## Reporting a vulnerability

**Please don't report security issues in public issues, pull requests or discussions.**

Report them privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**, or go straight to [the private reporting form](https://github.com/Tengis0618/gateway-threat-sdk/security/advisories/new). Only the maintainers can see the report.

Please include:

- which package and version is affected (`@sudoblessed/gateway-pay-*`, `GatewayPaySDK`, the mock gateway or the CI setup);
- what an attacker could do, and under which conditions;
- steps or code to reproduce it, ideally against the mock gateway;
- any fix you suggest.

Don't include real card data, real Apple Pay tokens or real credentials. Use the mock gateway or sandbox values.

You'll get a reply in the advisory. Once a fix is ready, it is released and the advisory is published, crediting you unless you'd rather not be named.

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x | Yes |

Only the latest 0.1.x release receives fixes.

## Scope

In scope: the published packages (`@sudoblessed/gateway-pay-core`, `@sudoblessed/gateway-pay-web`, `@sudoblessed/gateway-pay-react-native`, `@sudoblessed/gateway-pay-server`, `GatewayPaySDK`), the contract they implement, and this repository's CI and release process.

Out of scope:

- **The mock gateway and merchant demo** as deployed services. They exist for tests and local demos; the mock gateway refuses to start with `NODE_ENV=production`. A flaw in them is in scope only if it would make the SDK's tests pass when they shouldn't.
- **Real gateways.** This repository doesn't operate one. Issues in a gateway belong with its provider; [GATEWAY-REQUIREMENTS.md](docs/security/GATEWAY-REQUIREMENTS.md) lists what a gateway must do.
- **Accepted risks** already recorded in the [threat model](docs/security/THREAT-MODEL.md) and [DEPENDENCIES.md](docs/security/DEPENDENCIES.md), such as development-only advisories in the React Native toolchain, unless you show they reach a published package.

## Security design

- [ARCHITECTURE.md](docs/security/ARCHITECTURE.md): components, trust boundaries and invariants
- [THREAT-MODEL.md](docs/security/THREAT-MODEL.md): threats T1-T15, their controls and the tests that cover them
- [GATEWAY-REQUIREMENTS.md](docs/security/GATEWAY-REQUIREMENTS.md): what a gateway must implement for the SDKs to be safe
- [DEPENDENCIES.md](docs/security/DEPENDENCIES.md): dependency policy, audit gate and accepted exceptions
- [adr/](docs/security/adr/): design decisions, such as why the SDKs don't pin certificates

This is a reference implementation and hasn't been certified for production payments.
