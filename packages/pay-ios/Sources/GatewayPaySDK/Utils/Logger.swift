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

    /// Redacts long secret-shaped strings (PANs, tokens, base64 blobs) for logging.
    /// Keeps four characters at each end so operators can correlate requests without leaking material.
    static func redact(_ value: String) -> String {
        guard value.count > 8 else { return "…" }
        return "\(value.prefix(4))…\(value.suffix(4))"
    }
}
