# @sudoblessed/gateway-pay-web

Accept Apple Pay on the web through a payment gateway. Your server sets the amount; the browser never holds an API key.

> **A reference implementation, not a certified payment product.** It is tested against a mock gateway with a simulated Apple Pay sheet, and has not yet made a payment with a real Apple Pay sheet or gateway. Make a sandbox payment and review the [security docs](https://github.com/Tengis0618/gateway-threat-sdk/tree/main/docs/security) before taking real payments.

```bash
npm install @sudoblessed/gateway-pay-web
```

You also need a server that creates payment intents, for example with [`@sudoblessed/gateway-pay-server`](https://www.npmjs.com/package/@sudoblessed/gateway-pay-server), and a gateway that implements the [required controls](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/docs/security/GATEWAY-REQUIREMENTS.md).

```ts
import { GatewayPay, loadApplePaySDK, createApplePayButton } from "@sudoblessed/gateway-pay-web";

const pay = new GatewayPay({ environment: "sandbox", baseUrl: "https://gateway.example.com/sdk/applepay" });
await loadApplePaySDK();

// clientSecret comes from your server. Prepare before the click; the button authorizes in it.
const payment = await pay.preparePayment({ clientSecret });
const button = await createApplePayButton({
    sdk: pay,
    payment,
    merchantIdentifier: "merchant.com.example.shop",
    onSuccess: (response) => console.log(response.status), // for display only
});
if (button) document.querySelector("#pay")!.appendChild(button);
```

Fulfil orders from the gateway's signed webhook, never from the result in the browser. Apple Pay also needs HTTPS and a domain verified with Apple.

## Documentation

- [User Guide](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/Merchant-Doc.md#6-web-guide--sudoblessedgateway-pay-web): installation, configuration, errors and the go-live checklist
- [Changelog](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/CHANGELOG.md)
- [Report a vulnerability](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/SECURITY.md) privately, not in a public issue

Apache-2.0
