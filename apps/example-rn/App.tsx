import React, { useMemo, useState } from "react";
import { SafeAreaView, ScrollView, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { GatewayPay, type PaymentResponse } from "@sudoblessed/gateway-pay-react-native";
import { env } from "./env.generated";

export default function App() {
    const pay = useMemo(
        () =>
            new GatewayPay({
                environment: env.GATEWAY_ENVIRONMENT === "production" ? "production" : "sandbox",
                baseUrl: env.GATEWAY_BASE_URL,
                ...(env.GATEWAY_HEADER_PREFIX && { headerPrefix: env.GATEWAY_HEADER_PREFIX }),
                webCheckoutUrl: env.GATEWAY_WEB_CHECKOUT_URL,
            }),
        [],
    );

    const [status, setStatus] = useState<string>("Idle");
    const [busy, setBusy] = useState(false);

    const onPress = async () => {
        setBusy(true);
        setStatus("Contacting gateway…");
        try {
            // The merchant server sets the price and returns a single-use clientSecret.
            const checkout = await fetch(`${env.GATEWAY_MERCHANT_URL}/checkout`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ product: "coffee" }),
            });
            const { clientSecret } = (await checkout.json()) as { clientSecret: string };
            const response: PaymentResponse = await pay.authorize({ clientSecret });
            setStatus(JSON.stringify(response, null, 2));
        } catch (err) {
            setStatus(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: "#f9f9f9" }}>
            <StatusBar barStyle="dark-content" />
            <ScrollView contentContainerStyle={{ padding: 24 }}>
                <Text style={{ fontSize: 24, fontWeight: "600", marginBottom: 8 }}>Gateway Pay demo</Text>
                <Text style={{ marginBottom: 24, color: "#555" }}>
                    Pay for a coffee via Apple Pay (iOS) or the gateway web checkout (Android fallback). The merchant server sets the price.
                </Text>
                <TouchableOpacity
                    onPress={onPress}
                    disabled={busy}
                    style={{
                        backgroundColor: busy ? "#666" : "#000",
                        borderRadius: 8,
                        paddingVertical: 14,
                        alignItems: "center",
                    }}
                >
                    <Text style={{ color: "white", fontSize: 16, fontWeight: "500" }}>
                        {busy ? "Working…" : "Pay with Apple Pay"}
                    </Text>
                </TouchableOpacity>
                <View
                    style={{
                        marginTop: 24,
                        padding: 16,
                        borderRadius: 8,
                        backgroundColor: "#f0f0f0",
                    }}
                >
                    <Text style={{ fontFamily: "Menlo", fontSize: 12 }}>{status}</Text>
                </View>
            </ScrollView>
        </SafeAreaView>
    );
}
