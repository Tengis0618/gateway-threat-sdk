import Foundation
import PassKit

public struct ApplePayToken: Codable, Equatable, Sendable {
    public struct PaymentData: Codable, Equatable, Sendable {
        public enum Version: String, Codable, Sendable {
            case ec  = "EC_v1"
            case rsa = "RSA_v1"
        }

        public struct Header: Codable, Equatable, Sendable {
            public let ephemeralPublicKey: String?
            public let wrappedKey: String?
            public let publicKeyHash: String
            public let transactionId: String

            public init(ephemeralPublicKey: String?, wrappedKey: String?, publicKeyHash: String, transactionId: String) {
                self.ephemeralPublicKey = ephemeralPublicKey
                self.wrappedKey = wrappedKey
                self.publicKeyHash = publicKeyHash
                self.transactionId = transactionId
            }
        }

        public let version: Version
        public let data: String
        public let signature: String
        public let header: Header

        public init(version: Version, data: String, signature: String, header: Header) {
            self.version = version
            self.data = data
            self.signature = signature
            self.header = header
        }
    }

    public struct PaymentMethod: Codable, Equatable, Sendable {
        public enum MethodType: String, Codable, Sendable {
            case debit
            case credit
            case prepaid
            case store
        }

        public let displayName: String
        public let network: String
        public let type: MethodType

        public init(displayName: String, network: String, type: MethodType) {
            self.displayName = displayName
            self.network = network
            self.type = type
        }
    }

    public let paymentData: PaymentData
    public let paymentMethod: PaymentMethod
    public let transactionIdentifier: String

    public init(paymentData: PaymentData, paymentMethod: PaymentMethod, transactionIdentifier: String) {
        self.paymentData = paymentData
        self.paymentMethod = paymentMethod
        self.transactionIdentifier = transactionIdentifier
    }
}

public extension ApplePayToken {
    /// Builds a token from the raw `paymentData` JSON that PassKit returns, and refuses anything
    /// that can't be a real token rather than sending placeholder values to the gateway.
    init(paymentData raw: Data, paymentMethod: PaymentMethod, transactionIdentifier: String) throws {
        guard !raw.isEmpty else {
            throw GatewayError.invalidToken(
                "Apple Pay returned an empty payment token. The iOS simulator does this; use a real device."
            )
        }
        let decoded: PaymentData
        do {
            decoded = try JSONDecoder.gateway.decode(PaymentData.self, from: raw)
        } catch {
            throw GatewayError.invalidToken("Apple Pay returned a malformed payment token")
        }
        let header = decoded.header
        let hasKey = !(header.ephemeralPublicKey ?? "").isEmpty || !(header.wrappedKey ?? "").isEmpty
        guard !decoded.data.isEmpty, !decoded.signature.isEmpty,
              !header.publicKeyHash.isEmpty, !header.transactionId.isEmpty, hasKey,
              !transactionIdentifier.isEmpty else {
            throw GatewayError.invalidToken("Apple Pay returned an incomplete payment token")
        }
        self.init(paymentData: decoded, paymentMethod: paymentMethod, transactionIdentifier: transactionIdentifier)
    }

    /// Extracts the wire representation from a PKPayment produced by PassKit.
    init(payment: PKPayment) throws {
        let pkMethod = payment.token.paymentMethod
        try self.init(
            paymentData: payment.token.paymentData,
            paymentMethod: PaymentMethod(
                displayName: pkMethod.displayName ?? "",
                network: pkMethod.network?.rawValue ?? "",
                type: PaymentMethod.MethodType(from: pkMethod.type)
            ),
            transactionIdentifier: payment.token.transactionIdentifier
        )
    }
}

private extension ApplePayToken.PaymentMethod.MethodType {
    init(from pk: PKPaymentMethodType) {
        switch pk {
        case .debit:   self = .debit
        case .credit:  self = .credit
        case .prepaid: self = .prepaid
        case .store:   self = .store
        default:       self = .credit
        }
    }
}