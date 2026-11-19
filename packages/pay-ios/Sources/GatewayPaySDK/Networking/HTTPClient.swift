import Foundation

final class HTTPClient {
    static let defaultHeaderPrefix = "X-Pay"

    private let apiKey: String
    private let baseURL: URL
    private let headerPrefix: String
    private let session: URLSession
    private let log: LogSink
    private let decoder = JSONDecoder.gateway
    private let encoder = JSONEncoder.gateway

    init(apiKey: String,
         baseURL: URL,
         headerPrefix: String = HTTPClient.defaultHeaderPrefix,
         session: URLSession = .shared,
         log: @escaping LogSink = Logger.networkSink) {
        self.apiKey = apiKey
        self.baseURL = baseURL
        self.headerPrefix = headerPrefix
        self.session = session
        self.log = log
    }

    func openSession() async throws -> MerchantSession {
        try await post(path: Endpoints.session, body: EmptyBody())
    }

    func validateMerchant(validationURL: URL,
                          domain: String,
                          displayName: String) async throws -> ApplePayMerchantSession {
        try await post(
            path: Endpoints.validateMerchant,
            body: ValidateMerchantRequest(
                validationURL: validationURL.absoluteString,
                domainName: domain,
                displayName: displayName
            )
        )
    }

    func authorize(request: PaymentRequest,
                   token: ApplePayToken,
                   sessionToken: String) async throws -> PaymentResponse {
        try await post(
            path: Endpoints.payments,
            body: AuthorizeBody(
                request: request,
                token: token,
                sessionToken: sessionToken
            ),
            idempotencyKey: request.idempotencyKey ?? UUID().uuidString
        )
    }

    private func post<B: Encodable, R: Decodable>(
        path: String,
        body: B,
        idempotencyKey: String? = nil
    ) async throws -> R {
        var req = URLRequest(url: baseURL.appendingPathComponent(path))
        req.httpMethod = "POST"
        req.setValue("Bearer \(apiKey)",        forHTTPHeaderField: "Authorization")
        req.setValue("application/json",        forHTTPHeaderField: "Content-Type")
        req.setValue("application/json",       forHTTPHeaderField: "Accept")
        req.setValue("GatewayPaySDK-iOS/2.0.0", forHTTPHeaderField: "X-Sdk-Version")
        req.setValue("@Gateway/pay-core",       forHTTPHeaderField: "\(headerPrefix)-Gateway")
        req.setValue("1.0.0",                   forHTTPHeaderField: "\(headerPrefix)-Version")
        req.setValue(idempotencyKey ?? UUID().uuidString,
                     forHTTPHeaderField: "Idempotency-Key")
        req.httpBody = try encoder.encode(body)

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
