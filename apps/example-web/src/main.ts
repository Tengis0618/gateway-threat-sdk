import { GatewayPay, loadApplePaySDK, type PreparedPayment } from "@sudoblessed/gateway-pay-web";
import type { PaymentResponse } from "@sudoblessed/gateway-pay-core";

const env = import.meta.env;
const baseUrl = env.VITE_GATEWAY_BASE_URL;
if (!baseUrl) throw new Error("Set VITE_GATEWAY_BASE_URL in apps/example-web/.env.local");
const merchantUrl = env.VITE_MERCHANT_URL ?? "/merchant";
const simulate = env.VITE_SIMULATE_APPLE_PAY === "true";

// Simulated Apple Pay lets the whole flow run against the mock gateway in any browser.
if (simulate) {
    const { installSimulatedApplePay } = await import("@gateway/mock-gateway/simulator");
    installSimulatedApplePay(window);
}

const pay = new GatewayPay({
    environment: env.VITE_GATEWAY_ENVIRONMENT === "production" ? "production" : "sandbox",
    baseUrl, // a relative path is routed through the Vite proxy
    ...(env.VITE_GATEWAY_HEADER_PREFIX && { headerPrefix: env.VITE_GATEWAY_HEADER_PREFIX }),
});

const container = document.querySelector<HTMLDivElement>("#apple-pay-container")!;
const out = document.querySelector<HTMLPreElement>("#out")!;

interface Checkout {
    intentId: string;
    payment: PreparedPayment;
}

/** Asks the merchant server for a payment intent, then prepares it before the customer clicks. */
async function checkout(): Promise<Checkout> {
    const res = await fetch(`${merchantUrl}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product: "coffee" }),
    });
    if (!res.ok) throw new Error(`Merchant server returned ${res.status}`);
    const { clientSecret, intentId } = (await res.json()) as { clientSecret: string; intentId: string };
    return { intentId, payment: await pay.preparePayment({ clientSecret }) };
}

/** The order status as the merchant server knows it, from the gateway's signed webhook. */
async function confirmedOrder(intentId: string): Promise<unknown> {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return (await fetch(`${merchantUrl}/orders/${intentId}`)).json();
}

function formatTotal(payment: PreparedPayment): string {
    const { amount, currency } = payment.intent.total;
    return `${(amount / 100).toFixed(2)} ${currency}`;
}

if (!simulate) await loadApplePaySDK();

if (!pay.canMakePayments()) {
    out.textContent =
        "Apple Pay isn't available in this browser. Open in Safari (macOS/iOS), or set VITE_SIMULATE_APPLE_PAY=true.";
} else {
    let current: Checkout | undefined;
    const btn = simulate ? document.createElement("button") : document.createElement("apple-pay-button");
    if (simulate) {
        btn.textContent = "Pay (simulated Apple Pay)";
    } else {
        btn.setAttribute("buttonstyle", "black");
        btn.setAttribute("type", "buy");
        btn.setAttribute("locale", "en-US");
    }

    /** Prepares the next payment. After a payment, the result stays on screen above the new prompt. */
    async function refresh(afterPayment = false) {
        current = undefined;
        const show = (text: string) => {
            out.textContent = afterPayment ? `${out.textContent}\n\n${text}` : text;
        };
        try {
            current = await checkout();
            show(`Ready to pay ${formatTotal(current.payment)}.`);
        } catch (err) {
            show(`Could not start checkout: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    btn.addEventListener("click", () => {
        if (!current) return;
        const { intentId, payment } = current;
        // authorize() is called straight from the click, with no await before it.
        pay.authorize(payment).then(
            async (response: PaymentResponse) => {
                out.textContent = `SDK result (for display only):\n${JSON.stringify(response, null, 2)}`;
                const order = await confirmedOrder(intentId);
                out.textContent += `\n\nMerchant server (from the signed webhook):\n${JSON.stringify(order, null, 2)}`;
                await refresh(true);
            },
            async (err: unknown) => {
                out.textContent = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
                await refresh(true);
            },
        );
    });

    container.appendChild(btn);
    await refresh();
}
