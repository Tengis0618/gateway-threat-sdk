import XCTest
import PassKit
@testable import GatewayPaySDK

final class PaymentSubmitterTests: XCTestCase {
    override func tearDown() { StubURLProtocol.reset() }

    private func submitter() -> PaymentSubmitter {
        PaymentSubmitter(http: HTTPClient(baseURL: Fixtures.baseURL, session: StubURLProtocol.makeSession(), log: { _ in }))
    }

    /// T1: the payment request carries the token and the session token only, never an amount.
    func testSendsOnlyTheTokenWithTheSessionToken() async throws {
        StubURLProtocol.handler = { _, _ in StubURLProtocol.Reply(body: Fixtures.paymentJSON(status: "AUTHORIZED")) }
        let outcome = await submitter().submit(token: Fixtures.token(), session: Fixtures.session(token: "st_abc"), idempotencyKey: "key-1")

        XCTAssertEqual(outcome.sheetStatus, .success)
        let (request, body) = try XCTUnwrap(StubURLProtocol.recorded().first)
        XCTAssertEqual(request.url?.path, "/v1/payments")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer st_abc")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Idempotency-Key"), "key-1")
        let json = try XCTUnwrap(try JSONSerialization.jsonObject(with: body) as? [String: Any])
        XCTAssertEqual(json.keys.sorted(), ["token"])
    }

    /// T4: a successful HTTP response that isn't a successful payment fails the sheet,
    /// but the response still reaches the caller.
    func testNonSuccessStatusesFailTheSheetButReturnTheResponse() async {
        for status in ["DECLINED", "FAILED", "PENDING"] {
            StubURLProtocol.handler = { _, _ in StubURLProtocol.Reply(body: Fixtures.paymentJSON(status: status)) }
            let outcome = await submitter().submit(token: Fixtures.token(), session: Fixtures.session(), idempotencyKey: "k")
            XCTAssertEqual(outcome.sheetStatus, .failure, status)
            guard case .success(let response) = outcome.result else { return XCTFail("expected a response for \(status)") }
            XCTAssertEqual(response.status.rawValue, status)
        }
    }

    func testGatewayErrorFailsTheSheet() async {
        StubURLProtocol.handler = { _, _ in StubURLProtocol.Reply(status: 422, body: Data(#"{"message":"amount mismatch"}"#.utf8)) }
        let outcome = await submitter().submit(token: Fixtures.token(), session: Fixtures.session(), idempotencyKey: "k")
        XCTAssertEqual(outcome.sheetStatus, .failure)
        guard case .failure(let error) = outcome.result else { return XCTFail("expected an error") }
        XCTAssertEqual(error.code, .validationFailed)
    }
}
