import XCTest
@testable import GatewayPaySDK

final class PaymentAuthorizationTests: XCTestCase {
    func testMinimalAuthorizationEncodesOnlyTheClientSecret() throws {
        let data = try JSONEncoder.gateway.encode(PaymentAuthorization(clientSecret: "pi_1_secret_x"))
        let dict = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(dict.keys.sorted(), ["clientSecret"])
    }

    func testCodableRoundTripPreservesAllFields() throws {
        let original = PaymentAuthorization(
            clientSecret: "pi_1_secret_x",
            idempotencyKey: "6f8e0b6a-2e57-4d5f-8a5d-6c9b6b1a2f3e",
            supportedNetworks: [.visa, .mastercard, .amex],
            supportedCountries: ["FR", "DE"],
            requiredBillingContactFields: [.postalAddress, .emailAddress],
            requiredShippingContactFields: [.postalAddress]
        )
        let decoded = try JSONDecoder.gateway.decode(PaymentAuthorization.self, from: JSONEncoder.gateway.encode(original))
        XCTAssertEqual(decoded, original)
    }

    func testDictionaryInitializerBridgesRNPayload() throws {
        let dict: NSDictionary = [
            "clientSecret": "pi_1_secret_x",
            "supportedNetworks": ["visa", "mastercard"],
            "requiredBillingContactFields": ["name"],
        ]
        let authorization = try PaymentAuthorization(dictionary: dict)
        XCTAssertEqual(authorization.clientSecret, "pi_1_secret_x")
        XCTAssertEqual(authorization.supportedNetworks, [.visa, .mastercard])
        XCTAssertEqual(authorization.requiredBillingContactFields, [.name])
    }

    func testDictionaryInitializerThrowsWithoutAClientSecret() {
        XCTAssertThrowsError(try PaymentAuthorization(dictionary: ["supportedNetworks": ["visa"]]))
    }

    /// T1: there is nowhere to put an amount on the client side.
    func testClientSuppliedAmountIsIgnored() throws {
        let dict: NSDictionary = ["clientSecret": "s", "total": ["currency": "USD", "amount": 1]]
        let data = try JSONEncoder.gateway.encode(try PaymentAuthorization(dictionary: dict))
        XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("total"))
    }
}
