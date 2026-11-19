import Foundation
import PassKit

enum PaymentRequestBuilder {
    /// Builds the Apple Pay request from the gateway session. Amount, currency and line items
    /// come only from the intent the merchant server created.
    static func build(session: MerchantSession, authorization: PaymentAuthorization) -> PKPaymentRequest {
        let intent = session.intent
        let r = PKPaymentRequest()
        r.merchantIdentifier   = session.appleMerchantId
        r.countryCode          = intent.countryCode
        r.currencyCode         = intent.total.currency
        r.merchantCapabilities = session.merchantCapabilities.toPK()
        r.supportedNetworks    = authorization.supportedNetworks?.toPK() ?? session.supportedNetworks.toPK()

        if let countries = authorization.supportedCountries {
            r.supportedCountries = Set(countries)
        }

        // Apple Pay wants major-unit decimals; the intent carries minor units, so divide by 100.
        let totalItem = PKPaymentSummaryItem(
            label: session.displayName,
            amount: NSDecimalNumber(value: Double(intent.total.amount) / 100.0),
            type: .final
        )

        var items: [PKPaymentSummaryItem] = intent.lineItems?.map { line in
            PKPaymentSummaryItem(
                label: line.label,
                amount: NSDecimalNumber(value: Double(line.amount) / 100.0),
                type: line.type == .pending ? .pending : .final
            )
        } ?? []
        items.append(totalItem)
        r.paymentSummaryItems = items

        if let billing = authorization.requiredBillingContactFields {
            r.requiredBillingContactFields = Set(billing.map { $0.toPK() })
        }
        if let shipping = authorization.requiredShippingContactFields {
            r.requiredShippingContactFields = Set(shipping.map { $0.toPK() })
        }

        return r
    }
}

private extension ContactField {
    func toPK() -> PKContactField {
        switch self {
        case .postalAddress: return .postalAddress
        case .name:          return .name
        case .phoneNumber:   return .phoneNumber
        case .emailAddress:  return .emailAddress
        }
    }
}
