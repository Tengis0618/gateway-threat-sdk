// A stand-in for Safari's ApplePaySession, for tests and local demos in any browser.
// It runs merchant validation, then "authorises" with a mock token for the requested total.
// Browser-safe: no Node imports.
import { createMockToken, type MockOutcome } from "./tokens";

export interface SimulatorOptions {
    outcome?: MockOutcome;
    /** Close the sheet instead of authorising, to test cancellation. */
    cancel?: boolean;
    /** Use this transaction ID, to test replay. */
    transactionId?: string;
    /** Report this amount in the token instead of the requested one, to test tampering. */
    overrideAmount?: number;
}

export interface SimulatorRecord {
    request?: ApplePayJS.ApplePayPaymentRequest;
    merchantValidated: boolean;
    completedStatus?: number;
    aborted: boolean;
}

export const SIMULATED_VALIDATION_URL = "https://apple-pay-gateway-cert.apple.com/paymentservices/startSession";

type Target = { ApplePaySession?: unknown };

/** Converts Apple's decimal string back to minor units without floating point. */
function toMinorUnits(amount: string): number {
    const [whole = "0", fraction = ""] = amount.split(".");
    return Number.parseInt(`${whole}${fraction}`, 10);
}

/** `on` is the object to install it on, usually `window`; defaults to `globalThis`. */
export function installSimulatedApplePay(on: object = globalThis, options: SimulatorOptions = {}) {
    const target = on as Target;
    const record: SimulatorRecord = { merchantValidated: false, aborted: false };
    const previous = target.ApplePaySession;

    class SimulatedApplePaySession {
        static readonly STATUS_SUCCESS = 0;
        static readonly STATUS_FAILURE = 1;
        static canMakePayments() { return true; }
        static supportsVersion() { return true; }
        static applePayCapabilities() { return Promise.resolve({ paymentCredentialStatus: "paymentCredentialsAvailable" }); }

        onvalidatemerchant?: (event: { validationURL: string }) => void;
        onpaymentauthorized?: (event: { payment: { token: unknown } }) => void;
        oncancel?: () => void;
        private readonly request: ApplePayJS.ApplePayPaymentRequest;
        private resolveValidation?: () => void;

        constructor(_version: number, request: ApplePayJS.ApplePayPaymentRequest) {
            this.request = request;
            record.request = request;
        }

        begin() {
            void this.run();
        }

        private async run() {
            const validated = new Promise<void>((resolve) => { this.resolveValidation = resolve; });
            this.onvalidatemerchant?.({ validationURL: SIMULATED_VALIDATION_URL });
            await validated;
            if (record.aborted) return;
            if (options.cancel) {
                this.oncancel?.();
                return;
            }
            const token = createMockToken({
                amount: options.overrideAmount ?? toMinorUnits(this.request.total.amount),
                currency: this.request.currencyCode,
                outcome: options.outcome ?? "approve",
                ...(options.transactionId !== undefined && { transactionId: options.transactionId }),
            });
            this.onpaymentauthorized?.({ payment: { token } });
        }

        completeMerchantValidation(_session: unknown) {
            record.merchantValidated = true;
            this.resolveValidation?.();
        }

        completePayment(result: { status: number } | number) {
            record.completedStatus = typeof result === "number" ? result : result.status;
        }

        abort() {
            record.aborted = true;
            this.resolveValidation?.();
        }
    }

    target.ApplePaySession = SimulatedApplePaySession;
    return {
        record,
        uninstall() { target.ApplePaySession = previous; },
    };
}
