import XCTest
@testable import GatewayPaySDK

final class TokenHandlingTests: XCTestCase {
    override func tearDown() { StubURLProtocol.reset() }

    func testRedactsCredentialsInText() {
        XCTAssertEqual(Logger.redactSecrets("Bearer sess_abc123def456"), "Bearer [redacted]")
        XCTAssertEqual(Logger.redactSecrets("bad pi_7Gx_secret_Qz9-x8 given"), "bad pi_[redacted] given")
        XCTAssertEqual(Logger.redactSecrets("key sk_mock_abcdefgh123"), "key sk_[redacted]")
        XCTAssertEqual(Logger.redactSecrets("payment pay_1 for pi_1"), "payment pay_1 for pi_1")
    }

    /// T5: a gateway that echoes a credential back must not put it into a GatewayError.
    func testGatewayErrorMessagesAreRedacted() {
        let body = Data(#"{"message":"Unknown clientSecret pi_1_secret_abcDEF123"}"#.utf8)
        XCTAssertFalse(GatewayError.from(status: 401, body: body).message.contains("abcDEF123"))
    }

    func testSubmitterRefusesAnExpiredSessionWithoutANetworkCall() async {
        let http = HTTPClient(baseURL: Fixtures.baseURL, session: StubURLProtocol.makeSession(), log: { _ in })
        let submitter = PaymentSubmitter(http: http, now: { parseISODate("2026-11-20T10:11:00Z")! })
        let session = Fixtures.session(expiresAt: "2026-11-20T10:10:00Z")

        let outcome = await submitter.submit(token: Fixtures.token(), session: session, idempotencyKey: "k")

        XCTAssertEqual(outcome.sheetStatus, .failure)
        guard case .failure(let error) = outcome.result else { return XCTFail("expected failure") }
        XCTAssertEqual(error.code, .sessionExpired)
        XCTAssertTrue(StubURLProtocol.recorded().isEmpty)
    }

    func testAuthorizeRejectsASessionThatIsAlreadyExpired() throws {
        StubURLProtocol.handler = { _, _ in
            StubURLProtocol.Reply(body: try! JSONEncoder.gateway.encode(Fixtures.session(expiresAt: "2026-11-20T10:00:00Z")))
        }
        let sdk = try GatewayPaySDK(
            environment: .sandbox, baseURL: Fixtures.baseURL, headerPrefix: nil,
            session: StubURLProtocol.makeSession(), canMakePayments: { true },
            now: { parseISODate("2026-11-20T10:05:00Z")! }
        )
        let done = expectation(description: "completes")
        sdk.authorize(PaymentAuthorization(clientSecret: "pi_1_secret_x")) { result in
            if case .failure(let error) = result { XCTAssertEqual(error.code, .sessionExpired) } else { XCTFail("expected failure") }
            done.fulfill()
        }
        wait(for: [done], timeout: 5)
    }
}

/// T5, T9: SDK code never prints, or keeps tokens anywhere but memory.
final class SourceHygieneTests: XCTestCase {
    func testSourcesNeverLogOrPersist() throws {
        let sources = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Sources")
        let enumerator = try XCTUnwrap(FileManager.default.enumerator(at: sources, includingPropertiesForKeys: nil))
        let files = enumerator.compactMap { $0 as? URL }.filter { $0.pathExtension == "swift" }
        XCTAssertGreaterThan(files.count, 10)

        let forbidden = ["print(", "debugPrint(", "NSLog(", "UserDefaults", "SecItemAdd", "SecItemUpdate", "NSKeyedArchiver", ".write(to:"]
        for file in files {
            let text = try String(contentsOf: file, encoding: .utf8)
                .split(separator: "\n").filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }.joined(separator: "\n")
            for pattern in forbidden {
                XCTAssertFalse(text.contains(pattern), "\(file.lastPathComponent) uses \(pattern)")
            }
        }
    }
}
