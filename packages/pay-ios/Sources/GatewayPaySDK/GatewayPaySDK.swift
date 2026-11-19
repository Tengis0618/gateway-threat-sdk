import Foundation
import PassKit

public enum GatewayEnvironment: String, Codable, Sendable {
    case sandbox
    case production
}

public final class GatewayPaySDK {
    private let http: HTTPClient
    private let coordinator: ApplePayCoordinator
    private let canMakePaymentsCheck: () -> Bool

    private let lock = NSLock()
    private var inFlight = false

    public convenience init(apiKey: String, environment: GatewayEnvironment, baseURL: URL, headerPrefix: String? = nil) {
        self.init(
            apiKey: apiKey,
            environment: environment,
            baseURL: baseURL,
            headerPrefix: headerPrefix,
            session: .shared,
            canMakePayments: { PKPaymentAuthorizationController.canMakePayments() }
        )
    }

    /// Designated initialiser with the dependencies tests replace.
    init(apiKey: String,
         environment: GatewayEnvironment,
         baseURL: URL,
         headerPrefix: String?,
         session: URLSession,
         canMakePayments: @escaping () -> Bool) {
        self.http = HTTPClient(
            apiKey: apiKey,
            baseURL: baseURL,
            headerPrefix: headerPrefix ?? HTTPClient.defaultHeaderPrefix,
            session: session
        )
        self.coordinator = ApplePayCoordinator(http: http)
        self.canMakePaymentsCheck = canMakePayments
    }

    public static func canMakePayments() -> Bool {
        PKPaymentAuthorizationController.canMakePayments()
    }

    /// Opens a merchant session, presents the Apple Pay sheet, and forwards the
    /// encrypted token to the gateway. Completion fires exactly once with either
    /// the PaymentResponse or a GatewayError. Check `response.status`: only
    /// AUTHORIZED and CAPTURED are successful payments.
    ///
    /// Only one payment can run at a time; a second call fails with `.paymentInProgress`.
    public func authorize(_ request: PaymentRequest,
                          completion: @escaping (Result<PaymentResponse, GatewayError>) -> Void) {
        guard beginFlow() else {
            completion(.failure(.paymentInProgress))
            return
        }
        let finish = once { [weak self] (result: Result<PaymentResponse, GatewayError>) in
            self?.endFlow()
            completion(result)
        }

        guard canMakePaymentsCheck() else {
            finish(.failure(.applePayUnavailable))
            return
        }
        Task {
            do {
                let session = try await http.openSession()
                let apRequest = PaymentRequestBuilder.build(request: request, session: session)
                try await coordinator.present(
                    apRequest: apRequest,
                    request: request,
                    session: session,
                    completion: finish
                )
            } catch let err as GatewayError {
                finish(.failure(err))
            } catch {
                finish(.failure(.network(error)))
            }
        }
    }

    private func beginFlow() -> Bool {
        lock.lock(); defer { lock.unlock() }
        if inFlight { return false }
        inFlight = true
        return true
    }

    private func endFlow() {
        lock.lock(); inFlight = false; lock.unlock()
    }
}

/// Wraps a completion so that only its first call has any effect.
func once<T>(_ body: @escaping (T) -> Void) -> (T) -> Void {
    let lock = NSLock()
    var called = false
    return { value in
        lock.lock()
        let first = !called
        called = true
        lock.unlock()
        if first { body(value) }
    }
}
