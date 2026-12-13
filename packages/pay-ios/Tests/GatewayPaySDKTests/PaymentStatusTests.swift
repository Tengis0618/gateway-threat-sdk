import XCTest
import PassKit
@testable import GatewayPaySDK

/// T4: only AUTHORIZED and CAPTURED may complete the Apple Pay sheet with success.
final class PaymentStatusTests: XCTestCase {
    func testOnlyAuthorizedAndCapturedAreSuccessful() {
        XCTAssertTrue(PaymentStatus.authorized.isSuccessful)
        XCTAssertTrue(PaymentStatus.captured.isSuccessful)
        XCTAssertFalse(PaymentStatus.pending.isSuccessful)
        XCTAssertFalse(PaymentStatus.declined.isSuccessful)
        XCTAssertFalse(PaymentStatus.failed.isSuccessful)
    }

    func testSheetStatusFollowsSuccess() {
        XCTAssertEqual(PaymentStatus.authorized.sheetStatus, .success)
        XCTAssertEqual(PaymentStatus.captured.sheetStatus, .success)
        XCTAssertEqual(PaymentStatus.pending.sheetStatus, .failure)
        XCTAssertEqual(PaymentStatus.declined.sheetStatus, .failure)
        XCTAssertEqual(PaymentStatus.failed.sheetStatus, .failure)
    }
}
