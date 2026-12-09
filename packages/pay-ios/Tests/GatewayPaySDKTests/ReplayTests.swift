import XCTest
@testable import GatewayPaySDK

/// T8: retries reuse one Idempotency-Key, and a lost response resolves to the gateway's record.
final class ReplayTests: XCTestCase {
    override func tearDown() { StubURLProtocol.reset() }

    private func submitter() -> PaymentSubmitter {
        PaymentSubmitter(http: HTTPClient(
            baseURL: Fixtures.baseURL, session: StubURLProtocol.makeSession(), log: { _ in },
            retryAttempts: 3, retryBaseDelayMs: 1
        ))
    }

    private static let lost = URLError(.networkConnectionLost)

    func testRetriesReuseOneIdempotencyKeyAndSucceed() async throws {
        var attempts = 0
        StubURLProtocol.handler = { _, _ in
            attempts += 1
            return attempts < 3 ? StubURLProtocol.Reply(error: Self.lost) : StubURLProtocol.Reply(body: Fixtures.paymentJSON(status: "AUTHORIZED"))
        }
        let outcome = await submitter().submit(token: Fixtures.token(), session: Fixtures.session(), idempotencyKey: "key-1")

        XCTAssertEqual(outcome.sheetStatus, .success)
        let keys = StubURLProtocol.recorded().map { $0.0.value(forHTTPHeaderField: "Idempotency-Key") }
        XCTAssertEqual(keys, ["key-1", "key-1", "key-1"])
    }

    func testGeneratedKeyIsAlsoStableAcrossRetries() async throws {
        var attempts = 0
        StubURLProtocol.handler = { _, _ in
            attempts += 1
            return attempts < 2 ? StubURLProtocol.Reply(error: Self.lost) : StubURLProtocol.Reply(body: Data("{}".utf8))
        }
        let http = HTTPClient(baseURL: Fixtures.baseURL, session: StubURLProtocol.makeSession(), log: { _ in }, retryBaseDelayMs: 1)
        _ = try? await http.openSession(clientSecret: "pi_1_secret_x")
        let keys = StubURLProtocol.recorded().compactMap { $0.0.value(forHTTPHeaderField: "Idempotency-Key") }
        XCTAssertEqual(keys.count, 2)
        XCTAssertEqual(Set(keys).count, 1)
    }

    func testLostResponseResolvesThroughTheStatusLookup() async throws {
        StubURLProtocol.handler = { request, _ in
            request.url?.path == "/v1/session/payment"
                ? StubURLProtocol.Reply(body: Fixtures.paymentJSON(status: "AUTHORIZED"))
                : StubURLProtocol.Reply(error: Self.lost)
        }
        let outcome = await submitter().submit(token: Fixtures.token(), session: Fixtures.session(token: "st_1"), idempotencyKey: "k")

        XCTAssertEqual(outcome.sheetStatus, .success)
        guard case .success(let response) = outcome.result else { return XCTFail("expected the recovered payment") }
        XCTAssertEqual(response.id, "pay_1")
        let lookup = try XCTUnwrap(StubURLProtocol.recorded().last?.0)
        XCTAssertEqual(lookup.httpMethod, "GET")
        XCTAssertEqual(lookup.value(forHTTPHeaderField: "Authorization"), "Bearer st_1")
        XCTAssertNil(lookup.value(forHTTPHeaderField: "Idempotency-Key"))
    }

    func testNoPaymentOnRecordKeepsTheOriginalError() async {
        StubURLProtocol.handler = { request, _ in
            request.url?.path == "/v1/session/payment"
                ? StubURLProtocol.Reply(status: 404, body: Data(#"{"message":"none"}"#.utf8))
                : StubURLProtocol.Reply(error: Self.lost)
        }
        let outcome = await submitter().submit(token: Fixtures.token(), session: Fixtures.session(), idempotencyKey: "k")
        guard case .failure(let error) = outcome.result else { return XCTFail("expected failure") }
        XCTAssertEqual(error.code, .networkError)
        XCTAssertEqual(outcome.sheetStatus, .failure)
    }

    func testFailedLookupReportsAnUnknownOutcome() async {
        StubURLProtocol.handler = { _, _ in StubURLProtocol.Reply(error: Self.lost) }
        let outcome = await submitter().submit(token: Fixtures.token(), session: Fixtures.session(), idempotencyKey: "k")
        guard case .failure(let error) = outcome.result else { return XCTFail("expected failure") }
        XCTAssertEqual(error.code, .paymentStatusUnknown)
    }

    func testGatewayErrorsAreNotRetried() async {
        StubURLProtocol.handler = { _, _ in StubURLProtocol.Reply(status: 409, body: Data(#"{"message":"used"}"#.utf8)) }
        let outcome = await submitter().submit(token: Fixtures.token(), session: Fixtures.session(), idempotencyKey: "k")
        guard case .failure(let error) = outcome.result else { return XCTFail("expected failure") }
        XCTAssertEqual(error.code, .conflict)
        XCTAssertEqual(StubURLProtocol.recorded().count, 1)
    }
}
