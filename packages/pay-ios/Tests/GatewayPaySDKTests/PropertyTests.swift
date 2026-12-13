import XCTest
@testable import GatewayPaySDK

/// Randomized checks of the same rules packages/core tests with fast-check. A fixed seed keeps
/// any failure reproducible: the message names the input that broke the rule.
final class PropertyTests: XCTestCase {
    /// SplitMix64: small, fast and deterministic.
    private struct SeededGenerator: RandomNumberGenerator {
        var state: UInt64
        mutating func next() -> UInt64 {
            state &+= 0x9E37_79B9_7F4A_7C15
            var z = state
            z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
            z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
            return z ^ (z >> 31)
        }
    }

    private var rng = SeededGenerator(state: 20_261_201)
    private let runs = 2_000

    /// T13: every amount formats exactly, with the currency's number of decimals.
    func testAmountsFormatExactly() {
        let currencies = ["USD", "EUR", "MNT", "JPY", "KRW", "VND", "KWD", "BHD", "TND", "CLF", "XYZ"]
        let maxSafe = 9_007_199_254_740_991
        for i in 0..<runs {
            let amount: Int
            switch i % 4 {
            case 0: amount = Int.random(in: -999...999, using: &rng)
            case 1: amount = Int.random(in: -maxSafe...maxSafe, using: &rng)
            case 2: amount = [0, 1, -1, 9, 10, 99, 100, 999, 1000, maxSafe, -maxSafe].randomElement(using: &rng)!
            default: amount = Int.random(in: 0...10_000_000, using: &rng)
            }
            let currency = currencies.randomElement(using: &rng)!
            let text = CurrencyFormat.string(minorUnits: amount, currency: currency)
            let exponent = CurrencyFormat.exponent(for: currency)

            let fraction = text.split(separator: ".", omittingEmptySubsequences: false).dropFirst().first
            XCTAssertEqual(fraction?.count ?? 0, exponent, "\(amount) \(currency) → \(text)")
            XCTAssertEqual(Int(text.replacingOccurrences(of: ".", with: "")), amount, "\(amount) \(currency) → \(text)")
            XCTAssertEqual(
                CurrencyFormat.decimal(minorUnits: amount, currency: currency),
                NSDecimalNumber(string: text, locale: Locale(identifier: "en_US_POSIX")),
                "\(amount) \(currency)"
            )
        }
    }

    /// T13: a clientSecret is accepted only if it is 1-256 safe characters, as in core.
    func testClientSecretRule() {
        let allowed = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-.")
        let other: [Character] = [" ", "\t", "\n", "\r", "/", ":", "=", "+", "é", "€", "\u{0}"]
        for _ in 0..<runs {
            let length = Int.random(in: 0...300, using: &rng)
            let pollute = Bool.random(using: &rng)
            let secret = String((0..<length).map { _ in
                pollute && Int.random(in: 0..<20, using: &rng) == 0 ? other.randomElement(using: &rng)! : allowed.randomElement(using: &rng)!
            })
            let expected = !secret.isEmpty && secret.count <= 256 && secret.allSatisfy { allowed.contains($0) }
            let accepted = (try? PaymentAuthorization(clientSecret: secret).validate()) != nil
            XCTAssertEqual(accepted, expected, "clientSecret \(secret.debugDescription)")
        }
    }

    /// T6: a base URL is accepted only if it is HTTPS, or plain HTTP to a loopback host.
    func testBaseURLRule() {
        let hosts = ["localhost", "127.0.0.1", "[::1]", "gateway.example.com", "localhost.evil.example", "10.0.0.1", "example"]
        let schemes = ["https", "http", "ftp", "ws"]
        for _ in 0..<runs {
            let scheme = schemes.randomElement(using: &rng)!
            let host = hosts.randomElement(using: &rng)!
            let port = Bool.random(using: &rng) ? ":\(Int.random(in: 1...65535, using: &rng))" : ""
            guard let url = URL(string: "\(scheme)://\(host)\(port)/sdk/applepay") else { continue }
            let accepted = (try? assertSecureBaseURL(url)) != nil
            let loopback = ["localhost", "127.0.0.1", "[::1]"].contains(host)
            XCTAssertEqual(accepted, scheme == "https" || (scheme == "http" && loopback), url.absoluteString)
        }
    }
}
