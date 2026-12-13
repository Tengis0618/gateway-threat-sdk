import Foundation

/// ISO 4217 minor-unit exponents, matching packages/core/src/currency.ts.
enum CurrencyFormat {
    private static let exponents: [String: Int] = [
        "BIF": 0, "CLP": 0, "DJF": 0, "GNF": 0, "ISK": 0, "JPY": 0, "KMF": 0, "KRW": 0, "PYG": 0,
        "RWF": 0, "UGX": 0, "UYI": 0, "VND": 0, "VUV": 0, "XAF": 0, "XOF": 0, "XPF": 0,
        "BHD": 3, "IQD": 3, "JOD": 3, "KWD": 3, "LYD": 3, "OMR": 3, "TND": 3,
        "CLF": 4, "UYW": 4,
    ]

    static func exponent(for currency: String) -> Int {
        exponents[currency.uppercased()] ?? 2
    }

    /// Formats integer minor units as a decimal string, without floating point.
    static func string(minorUnits amount: Int, currency: String) -> String {
        let exponent = exponent(for: currency)
        var digits = String(amount.magnitude)
        if digits.count < exponent + 1 {
            digits = String(repeating: "0", count: exponent + 1 - digits.count) + digits
        }
        let formatted = exponent == 0
            ? digits
            : "\(digits.dropLast(exponent)).\(digits.suffix(exponent))"
        return amount < 0 ? "-\(formatted)" : formatted
    }

    static func decimal(minorUnits amount: Int, currency: String) -> NSDecimalNumber {
        NSDecimalNumber(string: string(minorUnits: amount, currency: currency), locale: Locale(identifier: "en_US_POSIX"))
    }
}
