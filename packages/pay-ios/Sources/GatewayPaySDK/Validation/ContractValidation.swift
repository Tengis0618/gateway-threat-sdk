import Foundation

/// Checks that match packages/core/src/validation/schemas.ts. The shared cases in
/// fixtures/contract/cases.json keep the two implementations in step.
enum Limits {
    static let lineItems = 50
    static let credentialLength = 256
    static let networks = 32
    static let networkNameLength = 32
    static let merchantCapabilities = 4
}

private let credentialCharacters = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-.")

private func isCredential(_ value: String) -> Bool {
    !value.isEmpty && value.count <= Limits.credentialLength
        && value.unicodeScalars.allSatisfy { credentialCharacters.contains($0) }
}

private func isUpperLetters(_ value: String, count: Int) -> Bool {
    value.count == count && value.unicodeScalars.allSatisfy { ("A"..."Z").contains($0) }
}

func parseISODate(_ value: String) -> Date? {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let date = formatter.date(from: value) { return date }
    formatter.formatOptions = [.withInternetDateTime]
    return formatter.date(from: value)
}

/// Credentials only travel over HTTPS. Plain HTTP is allowed for loopback addresses, so local
/// development against the mock gateway works. Matches packages/core/src/transport.ts.
func assertSecureBaseURL(_ url: URL) throws {
    guard let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased(), !host.isEmpty else {
        throw GatewayError.validation("baseURL is not a valid URL")
    }
    if url.user != nil || url.password != nil {
        throw GatewayError.validation("baseURL must not contain credentials")
    }
    if scheme == "https" { return }
    if scheme == "http", ["localhost", "127.0.0.1", "::1", "[::1]"].contains(host) { return }
    throw GatewayError.validation("baseURL must use HTTPS; plain HTTP is only allowed for localhost")
}

extension PaymentAuthorization {
    /// Rejects input the SDK must not send: a malformed credential, key or country code.
    func validate() throws {
        guard isCredential(clientSecret) else {
            throw GatewayError.validation("clientSecret is not a valid credential")
        }
        if let key = idempotencyKey, UUID(uuidString: key) == nil {
            throw GatewayError.validation("idempotencyKey must be a UUID")
        }
        if let countries = supportedCountries {
            guard countries.count <= 250, countries.allSatisfy({ isUpperLetters($0, count: 2) }) else {
                throw GatewayError.validation("supportedCountries must be 2-letter ISO 3166 codes")
            }
        }
    }
}

extension PaymentIntentSummary {
    func validate() throws {
        guard !id.isEmpty, !reference.isEmpty, reference.count <= 64 else { throw invalid("intent.reference") }
        guard isUpperLetters(total.currency, count: 3) else { throw invalid("intent.total.currency") }
        guard total.amount >= 0 else { throw invalid("intent.total.amount") }
        guard isUpperLetters(countryCode, count: 2) else { throw invalid("intent.countryCode") }
        if let items = lineItems, !items.isEmpty {
            guard items.count <= Limits.lineItems,
                  items.allSatisfy({ !$0.label.isEmpty && $0.label.count <= 120 }),
                  items.reduce(0, { $0 + $1.amount }) == total.amount else {
                throw invalid("intent.lineItems")
            }
        }
    }
}

extension MerchantSession {
    /// Fails closed on a session that doesn't match the contract or the SDK's environment.
    func validate(expecting environment: GatewayEnvironment) throws {
        guard isCredential(sessionToken) else { throw invalid("sessionToken") }
        guard !appleMerchantId.isEmpty else { throw invalid("appleMerchantId") }
        guard !displayName.isEmpty, displayName.count <= 128 else { throw invalid("displayName") }
        guard !supportedNetworks.isEmpty, supportedNetworks.count <= Limits.networks,
              supportedNetworks.allSatisfy({ $0.count <= Limits.networkNameLength }) else { throw invalid("supportedNetworks") }
        guard merchantCapabilities.count <= Limits.merchantCapabilities else { throw invalid("merchantCapabilities") }
        guard parseISODate(expiresAt) != nil else { throw invalid("expiresAt") }
        try intent.validate()
        guard self.environment == environment else {
            throw GatewayError.validation(
                "The gateway is a \(self.environment.rawValue) gateway, but the SDK is configured for \(environment.rawValue)"
            )
        }
    }
}

extension MerchantSession {
    func isExpired(at date: Date) -> Bool {
        guard let expiry = parseISODate(expiresAt) else { return true }
        return date >= expiry
    }
}

extension PaymentResponse {
    /// A payment for another intent is never reported as this one.
    func validate(intentId expected: String) throws {
        guard !id.isEmpty, parseISODate(createdAt) != nil else { throw invalid("payment") }
        guard isUpperLetters(total.currency, count: 3), total.amount >= 0 else { throw invalid("payment.total") }
        guard intentId == expected else {
            throw GatewayError(code: .internalError, message: "The gateway returned a payment for a different intent")
        }
    }
}

private func invalid(_ field: String) -> GatewayError {
    GatewayError(code: .internalError, message: "The gateway returned an invalid response (\(field))")
}
