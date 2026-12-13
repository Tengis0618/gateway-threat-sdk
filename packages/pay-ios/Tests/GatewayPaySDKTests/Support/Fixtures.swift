import Foundation
@testable import GatewayPaySDK

enum Fixtures {
    static let baseURL = URL(string: "https://gateway.example.com")!

    static func session(token: String = "st_1", expiresAt: String = "2099-01-01T00:00:00Z") -> MerchantSession {
        MerchantSession(
            sessionToken: token,
            appleMerchantId: "merchant.com.example.pay",
            displayName: "Demo Shop",
            supportedNetworks: ["visa"],
            merchantCapabilities: [.supports3DS],
            expiresAt: expiresAt,
            environment: .sandbox,
            intent: PaymentIntentSummary(id: "pi_1", reference: "ORDER-1", total: Money(currency: "USD", amount: 4999), countryCode: "US")
        )
    }

    static func token(transactionId: String = "tx1") -> ApplePayToken {
        ApplePayToken(
            paymentData: .init(
                version: .ec, data: "ciphertext", signature: "sig",
                header: .init(ephemeralPublicKey: "eph", wrappedKey: nil, publicKeyHash: "hash", transactionId: transactionId)
            ),
            paymentMethod: .init(displayName: "Visa 1234", network: "Visa", type: .credit),
            transactionIdentifier: transactionId
        )
    }

    static func paymentJSON(status: String) -> Data {
        Data("""
        {"id":"pay_1","intentId":"pi_1","status":"\(status)","reference":"ORDER-1",
         "total":{"currency":"USD","amount":4999},"createdAt":"2026-01-01T00:00:00Z","environment":"sandbox"}
        """.utf8)
    }
}
