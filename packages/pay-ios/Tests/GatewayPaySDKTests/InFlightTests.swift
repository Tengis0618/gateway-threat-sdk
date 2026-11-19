import XCTest
@testable import GatewayPaySDK

/// T12: a second authorize() while one is running is rejected, not merged into the first.
final class InFlightTests: XCTestCase {
    override func tearDown() { StubURLProtocol.reset() }

    private func request() -> PaymentRequest {
        PaymentRequest(reference: "ORDER-1", total: Money(currency: "USD", amount: 100), countryCode: "US")
    }

    func testSecondAuthorizeFailsWhileFirstIsRunningThenFlowIsReleased() {
        let gate = DispatchSemaphore(value: 0)
        StubURLProtocol.gate = gate
        StubURLProtocol.handler = { _, _ in StubURLProtocol.Reply(status: 401, body: Data(#"{"message":"bad key"}"#.utf8)) }

        let sdk = GatewayPaySDK(
            apiKey: "k",
            environment: .sandbox,
            baseURL: URL(string: "https://gateway.example.com")!,
            headerPrefix: nil,
            session: StubURLProtocol.makeSession(),
            canMakePayments: { true }
        )

        let firstDone = expectation(description: "first completes")
        sdk.authorize(request()) { result in
            if case .failure(let error) = result { XCTAssertEqual(error.code, .invalidApiKey) }
            firstDone.fulfill()
        }

        let secondDone = expectation(description: "second rejected")
        sdk.authorize(request()) { result in
            if case .failure(let error) = result { XCTAssertEqual(error.code, .paymentInProgress) } else { XCTFail("expected failure") }
            secondDone.fulfill()
        }
        wait(for: [secondDone], timeout: 2)

        StubURLProtocol.gate = nil
        gate.signal()
        wait(for: [firstDone], timeout: 5)

        let thirdDone = expectation(description: "third runs")
        sdk.authorize(request()) { result in
            if case .failure(let error) = result { XCTAssertEqual(error.code, .invalidApiKey) } else { XCTFail("expected failure") }
            thirdDone.fulfill()
        }
        wait(for: [thirdDone], timeout: 5)
    }
}
