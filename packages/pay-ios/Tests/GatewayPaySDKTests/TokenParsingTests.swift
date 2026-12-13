import XCTest
@testable import GatewayPaySDK

/// T10: a token that can't be real must fail locally instead of reaching the gateway.
final class TokenParsingTests: XCTestCase {
    private let method = ApplePayToken.PaymentMethod(displayName: "Visa 1234", network: "Visa", type: .credit)

    private func paymentData(_ overrides: [String: Any] = [:], header: [String: Any] = [:]) -> Data {
        var h: [String: Any] = ["ephemeralPublicKey": "ephKey", "publicKeyHash": "hash", "transactionId": "tx1"]
        h.merge(header) { $1 }
        var body: [String: Any] = ["version": "EC_v1", "data": "ciphertext", "signature": "sig", "header": h]
        body.merge(overrides) { $1 }
        return try! JSONSerialization.data(withJSONObject: body)
    }

    func testParsesACompleteToken() throws {
        let token = try ApplePayToken(paymentData: paymentData(), paymentMethod: method, transactionIdentifier: "tx1")
        XCTAssertEqual(token.paymentData.version, .ec)
        XCTAssertEqual(token.paymentData.header.transactionId, "tx1")
    }

    func testEmptyPaymentDataThrows() {
        XCTAssertThrowsError(try ApplePayToken(paymentData: Data(), paymentMethod: method, transactionIdentifier: "tx1")) { error in
            XCTAssertEqual((error as? GatewayError)?.code, .validationFailed)
            XCTAssertTrue((error as? GatewayError)?.message.contains("simulator") == true)
        }
    }

    func testNonJSONPaymentDataThrows() {
        XCTAssertThrowsError(try ApplePayToken(paymentData: Data("not json".utf8), paymentMethod: method, transactionIdentifier: "tx1"))
    }

    func testUnknownVersionThrowsInsteadOfDefaulting() {
        XCTAssertThrowsError(try ApplePayToken(paymentData: paymentData(["version": "XYZ_v9"]), paymentMethod: method, transactionIdentifier: "tx1"))
    }

    func testMissingCiphertextOrSignatureThrows() {
        XCTAssertThrowsError(try ApplePayToken(paymentData: paymentData(["data": ""]), paymentMethod: method, transactionIdentifier: "tx1"))
        XCTAssertThrowsError(try ApplePayToken(paymentData: paymentData(["signature": ""]), paymentMethod: method, transactionIdentifier: "tx1"))
    }

    func testMissingKeyMaterialThrows() {
        XCTAssertThrowsError(try ApplePayToken(
            paymentData: paymentData(header: ["ephemeralPublicKey": ""]),
            paymentMethod: method,
            transactionIdentifier: "tx1"
        ))
    }

    func testMissingTransactionIdentifierThrows() {
        XCTAssertThrowsError(try ApplePayToken(paymentData: paymentData(), paymentMethod: method, transactionIdentifier: ""))
    }
}
