import { Hono } from "hono";
import { GatewayServerClient, verifyWebhook, WebhookVerificationError } from "@sudoblessed/gateway-pay-server";
import type { PaymentResponse } from "@sudoblessed/gateway-pay-core";

export interface MerchantAppOptions {
    gatewayUrl: string;
    secretKey: string;
    webhookSecret: string;
    /** The shop's own origin. Intents are bound to it. */
    origin: string;
    headerPrefix?: string;
    fetch?: typeof fetch;
    now?: () => number;
}

/**
 * Prices live on the server. The browser only says which product it wants, so it can't
 * change what is charged.
 */
export const PRODUCTS: Record<string, { label: string; amount: number; currency: string }> = {
    coffee: { label: "Coffee", amount: 450, currency: "USD" },
    beans: { label: "Coffee beans, 250 g", amount: 1299, currency: "USD" },
};

export interface Order {
    intentId: string;
    product: string;
    /** Set only from a verified webhook or a server-side lookup, never from the browser. */
    status: "awaiting_payment" | PaymentResponse["status"];
    paymentId?: string;
}

export function createMerchantApp(options: MerchantAppOptions) {
    const headerPrefix = options.headerPrefix ?? "X-Pay";
    const gateway = new GatewayServerClient({
        baseUrl: options.gatewayUrl,
        secretKey: options.secretKey,
        headerPrefix,
        ...(options.fetch !== undefined && { fetch: options.fetch }),
    });
    const orders = new Map<string, Order>();
    const app = new Hono();

    app.post("/checkout", async (c) => {
        const body = (await c.req.json().catch(() => ({}))) as { product?: string };
        const productId = body.product ?? "coffee";
        const product = PRODUCTS[productId];
        if (!product) return c.json({ message: "Unknown product" }, 404);

        const intent = await gateway.createPaymentIntent({
            reference: `ORDER-${crypto.randomUUID().slice(0, 8)}`,
            total: { currency: product.currency, amount: product.amount },
            lineItems: [{ label: product.label, amount: product.amount }],
            countryCode: "US",
            origin: options.origin,
        });
        orders.set(intent.id, { intentId: intent.id, product: productId, status: "awaiting_payment" });
        return c.json({ clientSecret: intent.clientSecret, intentId: intent.id, total: intent.total });
    });

    // Fulfilment happens here, from a webhook whose signature and age check out.
    app.post("/webhooks", async (c) => {
        const raw = await c.req.text();
        try {
            const event = verifyWebhook<PaymentResponse>(raw, c.req.header(`${headerPrefix}-Signature`), options.webhookSecret, {
                ...(options.now !== undefined && { now: options.now }),
            });
            const order = orders.get(event.data.intentId);
            if (order) {
                order.status = event.data.status;
                order.paymentId = event.data.id;
            }
            return c.json({ received: true });
        } catch (err) {
            if (err instanceof WebhookVerificationError) return c.json({ message: "Invalid webhook" }, 400);
            throw err;
        }
    });

    app.get("/orders/:intentId", (c) => {
        const order = orders.get(c.req.param("intentId"));
        return order ? c.json(order) : c.json({ message: "No such order" }, 404);
    });

    return { app, orders };
}
