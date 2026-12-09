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
    private let environment: GatewayEnvironment
    private let now: () -> Date

    private let lock = NSLock()
    private var inFlight = false

    /// Throws if `baseURL` isn't HTTPS (plain HTTP is allowed only for localhost).
    ///
    /// - Parameters:
    ///   - baseURL: The gateway URL, including any path prefix.
    ///   - headerPrefix: Prefix of the two identification headers. Defaults to `X-Pay`.
    public convenience init(environment: GatewayEnvironment, baseURL: URL, headerPrefix: String? = nil) throws {
        try self.init(
            environment: environment,
            baseURL: baseURL,
            headerPrefix: headerPrefix,
            session: .shared,
            canMakePayments: { PKPaymentAuthorizationController.canMakePayments() },
            now: Date.init
        )
    }

    /// Designated initialiser with the dependencies tests replace.
    init(environment: GatewayEnvironment,
         baseURL: URL,
         headerPrefix: String?,
         session: URLSession,
         canMakePayments: @escaping () -> Bool,
         now: @escaping () -> Date = Date.init) throws {
        try assertSecureBaseURL(baseURL)
        self.http = HTTPClient(
            baseURL: baseURL,
            headerPrefix: headerPrefix ?? HTTPClient.defaultHeaderPrefix,
            session: session
        )
        self.coordinator = ApplePayCoordinator(http: http, now: now)
        self.canMakePaymentsCheck = canMakePayments
        self.environment = environment
        self.now = now
    }

    public static func canMakePayments() -> Bool {
        PKPaymentAuthorizationController.canMakePayments()
    }

    /// Exchanges the clientSecret for a session, presents the Apple Pay sheet, and forwards the
    /// encrypted token to the gateway. Completion fires exactly once with either
    /// the PaymentResponse or a GatewayError. Check `response.status`: only
    /// AUTHORIZED and CAPTURED are successful payments.
    ///
    /// Only one payment can run at a time; a second call fails with `.paymentInProgress`.
    public func authorize(_ authorization: PaymentAuthorization,
                          completion: @escaping (Result<PaymentResponse, GatewayError>) -> Void) {
        guard beginFlow() else {
            completion(.failure(.paymentInProgress))
            return
        }
        let finish = once { [weak self] (result: Result<PaymentResponse, GatewayError>) in
            self?.endFlow()
            completion(result)
        }

        do {
            try authorization.validate()
        } catch let error as GatewayError {
            finish(.failure(error))
            return
        } catch {
            finish(.failure(.validation("Invalid payment authorization")))
            return
        }
        guard canMakePaymentsCheck() else {
            finish(.failure(.applePayUnavailable))
            return
        }
        Task {
            do {
                let session = try await http.openSession(clientSecret: authorization.clientSecret)
                try session.validate(expecting: environment)
                guard !session.isExpired(at: now()) else { throw GatewayError.sessionExpired }
                let apRequest = PaymentRequestBuilder.build(session: session, authorization: authorization)
                try await coordinator.present(
                    apRequest: apRequest,
                    session: session,
                    idempotencyKey: authorization.idempotencyKey ?? UUID().uuidString,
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
