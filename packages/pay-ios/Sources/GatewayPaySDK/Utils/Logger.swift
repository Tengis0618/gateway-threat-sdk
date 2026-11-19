import Foundation
import os

/// Receives one-line, already-redacted log messages. Injected so tests can check what is logged.
typealias LogSink = @Sendable (String) -> Void

enum Logger {
    private static let subsystem = "com.yourgateway.pay"

    static let net   = os.Logger(subsystem: subsystem, category: "network")
    static let apple = os.Logger(subsystem: subsystem, category: "applepay")
    static let sdk   = os.Logger(subsystem: subsystem, category: "sdk")

    /// Default sink for network failures. Messages only ever contain status, method, path and
    /// request ID, so they are safe to mark public.
    static let networkSink: LogSink = { message in
        Logger.net.error("\(message, privacy: .public)")
    }

    private static let secretPatterns: [NSRegularExpression] = [
        #"\bBearer\s+[A-Za-z0-9_\-.]+"#,
        #"\b[A-Za-z0-9]+_[A-Za-z0-9]+_secret_[A-Za-z0-9_\-]+"#,
        #"\b(?:sk|whsec|sess)_[A-Za-z0-9_\-]{8,}"#,
    ].map { try! NSRegularExpression(pattern: $0) }

    /// Masks secret-shaped values, matching packages/core/src/redact.ts.
    static func redactSecrets(_ text: String) -> String {
        var out = text
        for pattern in secretPatterns {
            let matches = pattern.matches(in: out, range: NSRange(out.startIndex..., in: out)).reversed()
            for match in matches {
                guard let range = Range(match.range, in: out) else { continue }
                let found = out[range]
                let keep = found.hasPrefix("Bearer") ? "Bearer " : String(found.prefix(through: found.firstIndex(of: "_")!))
                out.replaceSubrange(range, with: "\(keep)[redacted]")
            }
        }
        return out
    }

    /// Redacts long secret-shaped strings (PANs, tokens, base64 blobs) for logging.
    /// Keeps four characters at each end so operators can correlate requests without leaking material.
    static func redact(_ value: String) -> String {
        guard value.count > 8 else { return "…" }
        return "\(value.prefix(4))…\(value.suffix(4))"
    }
}
