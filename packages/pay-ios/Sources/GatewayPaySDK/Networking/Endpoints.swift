import Foundation

enum Endpoints {
    static let session = "/v1/session"
    static let payments = "/v1/payments"
    static let sessionPayment = "/v1/session/payment"
}

struct EmptyBody: Encodable {}

struct AuthorizeBody: Encodable {
    let token: ApplePayToken
}
