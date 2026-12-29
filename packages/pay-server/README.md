# @sudoblessed/gateway-pay-server

Node.js helpers for merchant servers taking Apple Pay through a payment gateway: create payment intents, look up payments and verify signed webhooks.

> **A reference implementation, not a certified payment product.** It is tested against a mock gateway with a simulated Apple Pay sheet, and has not yet made a payment with a real Apple Pay sheet or gateway. Make a sandbox payment and review the [security docs](https://github.com/Tengis0618/gateway-threat-sdk/tree/main/docs/security) before taking real payments.

```bash
npm install @sudoblessed/gateway-pay-server
```

Requires Node.js 22.12 or newer. Never use this package in a browser or app: it needs your secret key.

```ts
import { GatewayServerClient, verifyWebhook } from "@sudoblessed/gateway-pay-server";

const gateway = new GatewayServerClient({
    baseUrl: process.env.GATEWAY_URL!,
    secretKey: process.env.GATEWAY_SECRET_KEY!,
});

const intent = await gateway.createPaymentIntent({
    reference: "ORDER-1001",
    total: { currency: "USD", amount: 450 }, // integer minor units: $4.50
    countryCode: "US",
    origin: "https://shop.example",
});
// Send intent.clientSecret to your page or app.

// In your webhook route, pass the raw request body. It throws if the signature is wrong or old.
const event = verifyWebhook(rawBody, signatureHeader, process.env.GATEWAY_WEBHOOK_SECRET!);
```

## Documentation

- [User Guide](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/Merchant-Doc.md#5-server-guide--sudoblessedgateway-pay-server): installation, configuration, errors and the go-live checklist
- [Changelog](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/CHANGELOG.md)
- [Report a vulnerability](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/SECURITY.md) privately, not in a public issue

Apache-2.0
