import Foundation
import PassKit

public enum PaymentStatus: String, Codable, Sendable {
    case authorized = "AUTHORIZED"
    case captured   = "CAPTURED"
    case failed     = "FAILED"
    case declined   = "DECLINED"
    case pending    = "PENDING"
}

public extension PaymentStatus {
    /// Whether the Apple Pay sheet may report success. PENDING is not success: the customer
    /// sees a failed sheet, and the merchant gets the PENDING response to show "processing".
    var isSuccessful: Bool {
        self == .authorized || self == .captured
    }
}

extension PaymentStatus {
    var sheetStatus: PKPaymentAuthorizationStatus {
        isSuccessful ? .success : .failure
    }
}

public struct PaymentResponse: Codable, Equatable, Sendable {
    public let id: String
    public let intentId: String
    public let status: PaymentStatus
    public let reference: String
    public let total: Money
    public let createdAt: String
    public let authorizationCode: String?
    public let declineReason: String?
    public let environment: GatewayEnvironment

    public init(
        id: String,
        intentId: String,
        status: PaymentStatus,
        reference: String,
        total: Money,
        createdAt: String,
        authorizationCode: String? = nil,
        declineReason: String? = nil,
        environment: GatewayEnvironment
    ) {
        self.id = id
        self.intentId = intentId
        self.status = status
        self.reference = reference
        self.total = total
        self.createdAt = createdAt
        self.authorizationCode = authorizationCode
        self.declineReason = declineReason
        self.environment = environment
    }
}

public extension PaymentResponse {
    /// Serialises the response back into a JS-friendly dictionary for the RN bridge.
    func toDictionary() -> [String: Any] {
        guard let data = try? JSONEncoder.gateway.encode(self),
              let dict = try? JSONSerialization.jsonObject(with: data, options: []) as? [String: Any]
        else {
            return [:]
        }
        return dict
    }
}