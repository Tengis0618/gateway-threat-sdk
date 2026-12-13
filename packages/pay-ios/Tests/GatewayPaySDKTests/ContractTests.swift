import XCTest
@testable import GatewayPaySDK

/// Runs fixtures/contract/cases.json, the same file packages/core tests, so both SDKs
/// accept and reject the same data.
final class ContractTests: XCTestCase {
    private struct Case: Decodable {
        let name: String
        let value: AnyJSON
    }
    private struct Group: Decodable {
        let valid: [Case]
        let invalid: [Case]
    }
    private struct AmountCase: Decodable {
        let amount: Int
        let currency: String
        let expected: String
    }
    private struct Cases: Decodable {
        let merchantSession: Group
        let paymentResponse: Group
        let authorizeOptions: Group
        let amountFormat: [AmountCase]
    }

    private static let cases: Cases = {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // GatewayPaySDKTests
            .deletingLastPathComponent()  // Tests
            .deletingLastPathComponent()  // pay-ios
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
            .appendingPathComponent("fixtures/contract/cases.json")
        let data = try! Data(contentsOf: url)
        return try! JSONDecoder().decode(Cases.self, from: data)
    }()

    private func accepts(_ value: AnyJSON, _ check: (Data) throws -> Void) -> Bool {
        do {
            try check(try JSONEncoder().encode(value))
            return true
        } catch {
            return false
        }
    }

    func testMerchantSessionCases() {
        let check: (Data) throws -> Void = { data in
            try JSONDecoder.gateway.decode(MerchantSession.self, from: data).validate(expecting: .sandbox)
        }
        for c in Self.cases.merchantSession.valid { XCTAssertTrue(accepts(c.value, check), "should accept: \(c.name)") }
        for c in Self.cases.merchantSession.invalid { XCTAssertFalse(accepts(c.value, check), "should reject: \(c.name)") }
    }

    func testPaymentResponseCases() {
        let check: (Data) throws -> Void = { data in
            try JSONDecoder.gateway.decode(PaymentResponse.self, from: data).validate(intentId: "pi_1")
        }
        for c in Self.cases.paymentResponse.valid { XCTAssertTrue(accepts(c.value, check), "should accept: \(c.name)") }
        for c in Self.cases.paymentResponse.invalid { XCTAssertFalse(accepts(c.value, check), "should reject: \(c.name)") }
    }

    func testAuthorizeOptionsCases() {
        let check: (Data) throws -> Void = { data in
            try JSONDecoder.gateway.decode(PaymentAuthorization.self, from: data).validate()
        }
        for c in Self.cases.authorizeOptions.valid { XCTAssertTrue(accepts(c.value, check), "should accept: \(c.name)") }
        for c in Self.cases.authorizeOptions.invalid { XCTAssertFalse(accepts(c.value, check), "should reject: \(c.name)") }
    }

    func testAmountFormatCases() {
        for c in Self.cases.amountFormat {
            XCTAssertEqual(CurrencyFormat.string(minorUnits: c.amount, currency: c.currency), c.expected, "\(c.amount) \(c.currency)")
        }
        XCTAssertEqual(CurrencyFormat.decimal(minorUnits: 4999, currency: "USD"), NSDecimalNumber(string: "49.99"))
    }

    func testPaymentForAnotherIntentIsRejected() throws {
        let response = try JSONDecoder.gateway.decode(PaymentResponse.self, from: Fixtures.paymentJSON(status: "AUTHORIZED"))
        XCTAssertThrowsError(try response.validate(intentId: "pi_other")) { error in
            XCTAssertEqual((error as? GatewayError)?.code, .internalError)
        }
    }

    func testSessionFromTheOtherEnvironmentIsRejected() {
        XCTAssertThrowsError(try Fixtures.session().validate(expecting: .production)) { error in
            XCTAssertEqual((error as? GatewayError)?.code, .validationFailed)
        }
    }
}

/// Minimal JSON value, so fixture cases can be re-encoded and fed to the SDK's decoders.
enum AnyJSON: Codable {
    case null, bool(Bool), number(Double), string(String), array([AnyJSON]), object([String: AnyJSON])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([AnyJSON].self) { self = .array(v) }
        else { self = .object(try c.decode([String: AnyJSON].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .number(let v):
            if v.rounded() == v, abs(v) < 9.0e15 { try c.encode(Int64(v)) } else { try c.encode(v) }
        case .string(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }
}
