import XCTest
@testable import GatewayPaySDK

/// T9: failure logs carry status, method, path and request ID only.
final class HTTPClientLoggingTests: XCTestCase {
    override func tearDown() { StubURLProtocol.reset() }

    func testFailureLogExcludesCredentialsHeadersAndBody() async {
        StubURLProtocol.handler = { _, _ in
            StubURLProtocol.Reply(
                status: 500,
                headers: ["Content-Type": "application/json", "X-Request-Id": "req_123", "Set-Cookie": "sid=cookie-secret"],
                body: Data(#"{"message":"card 4242424242424242 belongs to Jane Doe"}"#.utf8)
            )
        }
        let capture = LogCapture()
        let client = HTTPClient(
            apiKey: "fake-credential-SUPERSECRET123",
            baseURL: URL(string: "https://gateway.example.com")!,
            session: StubURLProtocol.makeSession(),
            log: capture.sink
        )

        do {
            _ = try await client.openSession()
            XCTFail("Expected the 500 to throw")
        } catch {}

        let logged = capture.all
        XCTAssertTrue(logged.contains("HTTP 500 POST /v1/session"), logged)
        XCTAssertTrue(logged.contains("req_123"), logged)
        for secret in ["SUPERSECRET", "Bearer", "Authorization", "4242424242424242", "Jane Doe", "cookie-secret", "Idempotency"] {
            XCTAssertFalse(logged.contains(secret), "log leaked \(secret): \(logged)")
        }
    }

    func testDecodeFailureLogExcludesResponseValues() async {
        StubURLProtocol.handler = { _, _ in
            StubURLProtocol.Reply(status: 200, body: Data(#"{"sessionToken":"st_leaky_value"}"#.utf8))
        }
        let capture = LogCapture()
        let client = HTTPClient(
            apiKey: "k",
            baseURL: URL(string: "https://gateway.example.com")!,
            session: StubURLProtocol.makeSession(),
            log: capture.sink
        )

        do {
            _ = try await client.openSession()
            XCTFail("Expected the incomplete session to fail decoding")
        } catch {}

        XCTAssertTrue(capture.all.contains("decode failed POST /v1/session"), capture.all)
        XCTAssertFalse(capture.all.contains("st_leaky_value"), capture.all)
    }
}
