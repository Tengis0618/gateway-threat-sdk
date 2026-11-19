import Foundation
@testable import GatewayPaySDK

/// Answers URLSession requests from a test-supplied handler, so the SDK's HTTP code
/// runs for real without a network. Tests run serially, so static state is fine.
final class StubURLProtocol: URLProtocol {
    struct Reply {
        var status: Int = 200
        var headers: [String: String] = ["Content-Type": "application/json"]
        var body: Data = Data("{}".utf8)
        var error: Error?
    }

    nonisolated(unsafe) static var handler: ((URLRequest, Data) -> Reply)?
    /// When set, every response waits for this semaphore before it is delivered.
    nonisolated(unsafe) static var gate: DispatchSemaphore?
    nonisolated(unsafe) static var requests: [(URLRequest, Data)] = []
    private static let lock = NSLock()

    static func reset() {
        handler = nil
        gate = nil
        lock.lock(); requests = []; lock.unlock()
    }

    static func recorded() -> [(URLRequest, Data)] {
        lock.lock(); defer { lock.unlock() }
        return requests
    }

    static func makeSession() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubURLProtocol.self]
        return URLSession(configuration: config)
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let request = self.request
        let body = Self.readBody(request)
        Self.lock.lock(); Self.requests.append((request, body)); Self.lock.unlock()
        let handler = Self.handler
        let gate = Self.gate
        DispatchQueue.global().async {
            gate?.wait()
            let reply = handler?(request, body) ?? Reply(status: 500)
            if let error = reply.error {
                self.client?.urlProtocol(self, didFailWithError: error)
                return
            }
            let response = HTTPURLResponse(
                url: request.url!, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: reply.headers
            )!
            self.client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            self.client?.urlProtocol(self, didLoad: reply.body)
            self.client?.urlProtocolDidFinishLoading(self)
        }
    }

    override func stopLoading() {}

    /// URLSession moves httpBody into a stream before a URLProtocol sees it.
    private static func readBody(_ request: URLRequest) -> Data {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return Data() }
        stream.open(); defer { stream.close() }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let read = stream.read(&buffer, maxLength: buffer.count)
            if read <= 0 { break }
            data.append(buffer, count: read)
        }
        return data
    }
}

/// Collects log messages from an injected LogSink.
final class LogCapture: @unchecked Sendable {
    private let lock = NSLock()
    private var messages: [String] = []

    var sink: LogSink { { [weak self] message in self?.append(message) } }

    private func append(_ message: String) {
        lock.lock(); messages.append(message); lock.unlock()
    }

    var all: String {
        lock.lock(); defer { lock.unlock() }
        return messages.joined(separator: "\n")
    }
}
