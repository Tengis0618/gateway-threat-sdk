# @sudoblessed/gateway-pay-react-native

Accept Apple Pay in React Native apps through a payment gateway. On iOS it wraps the native `GatewayPaySDK`; on Android it opens your web checkout, because Apple Pay isn't available there.

> **A reference implementation, not a certified payment product.** It is tested against a mock gateway with a simulated Apple Pay sheet, and has not yet made a payment with a real Apple Pay sheet or gateway. Make a sandbox payment and review the [security docs](https://github.com/Tengis0618/gateway-threat-sdk/tree/main/docs/security) before taking real payments.

```bash
npm install @sudoblessed/gateway-pay-react-native
```

The native SDK isn't on CocoaPods trunk, so add it to your app target in `ios/Podfile`, at the **same version** as this package, then run `pod install`:

```ruby
pod 'GatewayPaySDK', :git => 'https://github.com/Tengis0618/gateway-threat-sdk.git', :tag => 'v0.1.1'
```

Requires React Native 0.75+ and iOS 15+, plus the Apple Pay capability in Xcode.

```ts
import { GatewayPay } from "@sudoblessed/gateway-pay-react-native";

const pay = new GatewayPay({
    environment: "sandbox",
    baseUrl: "https://gateway.example.com/sdk/applepay",
    webCheckoutUrl: "https://shop.example/checkout", // used on Android
});

// clientSecret comes from your server.
const response = await pay.authorize({ clientSecret }); // for display only
```

Fulfil orders from the gateway's signed webhook, never from the result in the app.

## Documentation

- [User Guide](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/Merchant-Doc.md#8-react-native-guide--sudoblessedgateway-pay-react-native): installation, configuration, errors and the go-live checklist
- [Changelog](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/CHANGELOG.md)
- [Report a vulnerability](https://github.com/Tengis0618/gateway-threat-sdk/blob/main/SECURITY.md) privately, not in a public issue

Apache-2.0
