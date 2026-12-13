import Foundation
import PassKit

/// Sends an authorised token to the gateway and decides what the sheet shows.
/// Kept apart from PassKit's controller so it can be tested without presenting a sheet.
struct PaymentSubmitter {
    let http: HTTPClient
    var now: () -> Date = Date.init

    struct Outcome {
        let sheetStatus: PKPaymentAuthorizationStatus
        let result: Result<PaymentResponse, GatewayError>
    }

    func submit(token: ApplePayToken, session: MerchantSession, idempotencyKey: String) async -> Outcome {
        // The sheet can stay open past the session's expiry; don't send an expired session.
        if session.isExpired(at: now()) {
            return Outcome(sheetStatus: .failure, result: .failure(.sessionExpired))
        }
        do {
            let response = try await submitOrRecover(token: token, session: session, idempotencyKey: idempotencyKey)
            try response.validate(intentId: session.intent.id)
            // Only AUTHORIZED and CAPTURED show success; the response itself still goes to the
            // caller, so a DECLINED or PENDING payment is reported accurately.
            return Outcome(sheetStatus: response.status.sheetStatus, result: .success(response))
        } catch let error as GatewayError {
            return Outcome(sheetStatus: .failure, result: .failure(error))
        } catch {
            return Outcome(sheetStatus: .failure, result: .failure(.network(error)))
        }
    }

    /// If every attempt lost its connection, the payment may still have been made, so ask the
    /// gateway before reporting a result.
    private func submitOrRecover(token: ApplePayToken, session: MerchantSession, idempotencyKey: String) async throws -> PaymentResponse {
        do {
            return try await http.authorize(token: token, sessionToken: session.sessionToken, idempotencyKey: idempotencyKey)
        } catch let error as GatewayError where error.code == .networkError || error.code == .timeout {
            let found: PaymentResponse?
            do {
                found = try await http.paymentForSession(sessionToken: session.sessionToken)
            } catch {
                throw GatewayError.statusUnknown(error)
            }
            // No payment for this session means nothing was charged, so the original error stands.
            guard let found else { throw error }
            return found
        }
    }
}
