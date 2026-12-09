import Foundation
import PassKit
#if os(macOS)
import AppKit
#endif

final class ApplePayCoordinator: NSObject, PKPaymentAuthorizationControllerDelegate {
    private let submitter: PaymentSubmitter
    private var controller: PKPaymentAuthorizationController?
    private var pendingSession: MerchantSession?
    private var pendingIdempotencyKey: String?
    private var completion: ((Result<PaymentResponse, GatewayError>) -> Void)?

    init(http: HTTPClient, now: @escaping () -> Date) {
        self.submitter = PaymentSubmitter(http: http, now: now)
    }

    func present(apRequest: PKPaymentRequest,
                 session: MerchantSession,
                 idempotencyKey: String,
                 completion: @escaping (Result<PaymentResponse, GatewayError>) -> Void) async throws {
        self.pendingSession = session
        self.pendingIdempotencyKey = idempotencyKey
        self.completion = completion

        let c = PKPaymentAuthorizationController(paymentRequest: apRequest)
        c.delegate = self
        self.controller = c

        let presented = await withCheckedContinuation { (cont: CheckedContinuation<Bool, Never>) in
            c.present { ok in cont.resume(returning: ok) }
        }
        if !presented {
            self.completion = nil
            throw GatewayError.applePayUnavailable
        }
    }

    // MARK: - PKPaymentAuthorizationControllerDelegate

    func paymentAuthorizationController(
        _ controller: PKPaymentAuthorizationController,
        didAuthorizePayment payment: PKPayment,
        handler completion: @escaping (PKPaymentAuthorizationResult) -> Void
    ) {
        guard let session = pendingSession, let idempotencyKey = pendingIdempotencyKey else {
            completion(PKPaymentAuthorizationResult(status: .failure, errors: nil))
            return
        }
        let userCompletion = self.completion

        // Fail closed: an empty or malformed token is never sent to the gateway.
        let token: ApplePayToken
        do {
            token = try ApplePayToken(payment: payment)
        } catch {
            completion(PKPaymentAuthorizationResult(status: .failure, errors: nil))
            userCompletion?(.failure(error as? GatewayError ?? .invalidToken("Apple Pay returned an unusable payment token")))
            self.completion = nil
            return
        }

        Task {
            let outcome = await submitter.submit(token: token, session: session, idempotencyKey: idempotencyKey)
            await MainActor.run {
                completion(PKPaymentAuthorizationResult(status: outcome.sheetStatus, errors: nil))
                userCompletion?(outcome.result)
                self.completion = nil
            }
        }
    }

    func paymentAuthorizationControllerWillAuthorizePayment(
        _ controller: PKPaymentAuthorizationController
    ) {
        // no-op; hook exists for merchants who want to update summary items before authorisation
    }

    func paymentAuthorizationControllerDidFinish(
        _ controller: PKPaymentAuthorizationController
    ) {
        controller.dismiss { [weak self] in
            // If completion was never invoked by didAuthorizePayment, the user cancelled the sheet.
            if let cb = self?.completion {
                cb(.failure(.userCancelled))
            }
            self?.cleanup()
        }
    }

    #if os(macOS)
    func presentationWindow(for controller: PKPaymentAuthorizationController) -> 
    NSWindow? {
        NSApplication.shared.keyWindow
    }
    #endif

    private func cleanup() {
        pendingSession = nil
        pendingIdempotencyKey = nil
        completion = nil
        controller = nil
    }
}
