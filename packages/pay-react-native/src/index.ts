import { Platform, Linking, NativeModules } from "react-native";
import {
    authorizeOptionsSchema, validate, assertSecureBaseUrl, GatewayError, ErrorCode, type AuthorizeOptions, type Environment, type PaymentResponse,
} from "@gateway/pay-core";

interface NativeGatewayPay {
    configure(environment: Environment, baseUrl: string, headerPrefix: string | null): Promise<void>;
    canMakePayments(): Promise<boolean>;
    authorize(options: AuthorizeOptions): Promise<PaymentResponse>;
}

const native: NativeGatewayPay | undefined = NativeModules.GatewayPay;

export interface GatewayPayOptions {
    environment: Environment,
    baseUrl: string,
    headerPrefix?: string,
    //Web fallback url used on android
    webCheckoutUrl: string;
}

export class GatewayPay {
    constructor(private readonly opts: GatewayPayOptions) {
        assertSecureBaseUrl(opts.baseUrl);
        if (Platform.OS === "ios") {
            if (!native) throw new Error("GatewayPay native module not linked")
            void native.configure(opts.environment, opts.baseUrl, opts.headerPrefix ?? null)
        }
    }

    async canMakePayments(): Promise<boolean> {
        if (Platform.OS === "ios") return native!.canMakePayments();
        return Promise.resolve(!!this.opts.webCheckoutUrl);
    }

    /**
     * Starts a payment with the single-use clientSecret your server got when it created the
     * payment intent. The amount is fixed by that intent. Check `response.status`, and fulfil
     * orders only from your server's webhook or payment lookup.
     */
    async authorize(options: AuthorizeOptions): Promise<PaymentResponse> {
        const validated = validate(authorizeOptionsSchema, options) as AuthorizeOptions;

        if (Platform.OS === "ios") {
            return native!.authorize(validated);
        }

        if (this.opts.webCheckoutUrl) {
            await Linking.openURL(this.opts.webCheckoutUrl);
            throw new GatewayError(ErrorCode.ApplePayUnavailable, "Redirected to web checkout on Android");
        }

        throw new GatewayError(ErrorCode.ApplePayUnavailable, "Apple Pay is IOS-only");
    }
}

export * from "@gateway/pay-core";
