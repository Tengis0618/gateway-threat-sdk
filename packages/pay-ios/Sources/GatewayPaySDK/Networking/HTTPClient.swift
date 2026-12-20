import Foundation

final class HTTPClient {
    static let defaultHeaderPrefix = "X-Pay"

    private let baseURL: URL
    private let headerPrefix: String
    private let session: URLSession
    private let log: LogSink
    private let retryAttempts: Int
    private let retryBaseDelayMs: Double
    private let decoder = JSONDecoder.gateway
    private let encoder = JSONEncoder.gateway

    init(baseURL: URL,
         headerPrefix: String = HTTPClient.defaultHeaderPrefix,
         session: URLSession = .shared,
         log: @escaping LogSink = Logger.networkSink,
         retryAttempts: Int = 3,
         retryBaseDelayMs: Double = 250) {
        self.baseURL = baseURL
        self.headerPrefix = headerPrefix
        self.session = session
        self.log = log
        self.retryAttempts = retryAttempts
        self.retryBaseDelayMs = retryBaseDelayMs
    }

    /// Exchanges the single-use clientSecret for a short-lived session.
    func openSession(clientSecret: String) async throws -> MerchantSession {
        try await send("POST", path: Endpoints.session, body: EmptyBody(), credential: clientSecret)
    }

    /// Sends only the token: the gateway takes the amount from the intent.
    func authorize(token: ApplePayToken, sessionToken: String, idempotencyKey: String) async throws -> PaymentResponse {
        try await send(
            "POST",
            path: Endpoints.payments,
            body: AuthorizeBody(token: token),
            credential: sessionToken,
            idempotencyKey: idempotencyKey
        )
    }

    /// The payment made with this session, or nil when there is none. Used after a lost response.
    func paymentForSession(sessionToken: String) async throws -> PaymentResponse? {
        do {
            let response: PaymentResponse = try await send("GET", path: Endpoints.sessionPayment, body: EmptyBody?.none, credential: sessionToken)
            return response
        } catch let error as GatewayError where error.httpStatus == 404 {
            return nil
        }
    }

    /// Retries network errors and timeouts. The Idempotency-Key is fixed before the first attempt,
    /// so every retry is the same request and the gateway can't charge twice.
    private func send<B: Encodable, R: Decodable>(
        _ method: String,
        path: String,
        body: B?,
        credential: String,
        idempotencyKey: String? = nil
    ) async throws -> R {
        let key = method == "GET" ? nil : (idempotencyKey ?? UUID().uuidString)
        return try await Retry.withBackoff(maxAttempts: retryAttempts, baseDelayMs: retryBaseDelayMs) {
            try await self.sendOnce(method, path: path, body: body, credential: credential, idempotencyKey: key)
        }
    }

    private func sendOnce<B: Encodable, R: Decodable>(
        _ method: String,
        path: String,
        body: B?,
        credential: String,
        idempotencyKey: String?
    ) async throws -> R {
        var req = URLRequest(url: baseURL.appendingPathComponent(path))
        req.httpMethod = method
        req.setValue("Bearer \(credential)",    forHTTPHeaderField: "Authorization")
        req.setValue("application/json",        forHTTPHeaderField: "Content-Type")
        req.setValue("application/json",       forHTTPHeaderField: "Accept")
        req.setValue("GatewayPaySDK-iOS/\(SDKInfo.version)", forHTTPHeaderField: "X-Sdk-Version")
        req.setValue("@Gateway/pay-core",       forHTTPHeaderField: "\(headerPrefix)-Gateway")
        req.setValue(SDKInfo.version,          forHTTPHeaderField: "\(headerPrefix)-Version")
        if let idempotencyKey {
            req.setValue(idempotencyKey, forHTTPHeaderField: "Idempotency-Key")
        }
        if let body {
            req.httpBody = try encoder.encode(body)
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: req)
        } catch {
            throw GatewayError.network(error)
        }

        guard let http = response as? HTTPURLResponse else {
            throw GatewayError.network(URLError(.badServerResponse))
        }
        guard (200..<300).contains(http.statusCode) else {
            logFailure(request: req, response: http, body: data)
            throw GatewayError.from(status: http.statusCode, body: data)
        }
        do {
            return try decoder.decode(R.self, from: data)
        } catch {
            // The decoding error can quote response values, so only the location is logged.
            log("decode failed \(Self.describe(req)) HTTP \(http.statusCode)")
            throw GatewayError(
                code: .internalError,
                message: "Failed to decode response",
                httpStatus: http.statusCode,
                underlying: error
            )
        }
    }

    /// Logs a failed response without headers or body, which can carry tokens or personal data.
    private func logFailure(request: URLRequest, response: HTTPURLResponse, body: Data) {
        let requestId = response.value(forHTTPHeaderField: "X-Request-Id") ?? "-"
        log("HTTP \(response.statusCode) \(Self.describe(request)) request_id=\(requestId)")
    }

    private static func describe(_ request: URLRequest) -> String {
        "\(request.httpMethod ?? "-") \(request.url?.path ?? "-")"
    }
}
