import XCTest
@testable import GatewayPaySDK

/// T6: credentials never travel over plain HTTP.
final class TransportTests: XCTestCase {
    func testAllowsHTTPSAndLoopback() {
        for value in ["https://gateway.example.com/sdk/applepay", "http://localhost:4010", "http://127.0.0.1:4010", "http://[::1]:4010"] {
            XCTAssertNoThrow(try assertSecureBaseURL(URL(string: value)!), value)
        }
    }

    func testRejectsPlainHTTPOtherSchemesAndCredentials() {
        for value in ["http://gateway.example.com", "http://localhost.evil.example", "ftp://gateway.example.com", "https://user:pass@gateway.example.com", "gateway.example.com"] {
            XCTAssertThrowsError(try assertSecureBaseURL(URL(string: value)!), value) { error in
                XCTAssertEqual((error as? GatewayError)?.code, .validationFailed)
            }
        }
    }

    func testPublicInitializerRefusesPlainHTTP() {
        XCTAssertThrowsError(try GatewayPaySDK(environment: .sandbox, baseURL: URL(string: "http://gateway.example.com")!))
        XCTAssertNoThrow(try GatewayPaySDK(environment: .sandbox, baseURL: URL(string: "https://gateway.example.com")!))
    }
}
