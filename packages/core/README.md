# @sudoblessed/gateway-pay-core

Shared types, validation, errors and HTTP client for the [Gateway Pay SDK](https://github.com/Tengis0618/gateway-threat-sdk) packages.

You rarely install this yourself: the web, server and React Native packages depend on it. Add it when you import its types directly.

> **A reference implementation, not a certified payment product.** It is tested against a mock gateway with a simulated Apple Pay sheet, and has not yet made a payment with a real Apple Pay sheet or gateway. Make a sandbox payment and review the [security docs](https://github.com/Tengis0618/gateway-threat-sdk/tree/main/docs/security) before taking real payments.

```bash
npm install @sudoblessed/gateway-pay-core
```

```ts
import { ErrorCode, GatewayError, formatMinorUnits, type PaymentResponse } from "@sudoblessed/gateway-pay-core";

formatMinorUnits(450, "USD"); // "4.50"
```

| Package | For |
|---|---|
| [`@sudoblessed/gateway-pay-server`](https://www.npmjs.com/package/@sudoblessed/gateway-pay-server) | Your Node.js server |
| [`@sudoblessed/gateway-pay-web`](https://www.npmjs.com/package/@sudoblessed/gateway-pay-web) | A web checkout |
| [`@sudoblessed/gateway-pay-react-native`](https://www.npmjs.com/package/@sudoblessed/gateway-pay-react-native) | A React Native app |

## Documentation

- [User Guide](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/Merchant-Doc.md): installation, configuration, errors and the go-live checklist
- [Changelog](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/CHANGELOG.md)
- [Report a vulnerability](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/SECURITY.md) privately, not in a public issue

Apache-2.0
