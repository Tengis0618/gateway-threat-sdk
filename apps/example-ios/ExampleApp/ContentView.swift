// xcode: set sdk=iOS

import SwiftUI
import PassKit
import GatewayPaySDK

struct ContentView: View {
    @State private var status: String = "Idle"
    @State private var busy: Bool = false

    private let sdk: GatewayPaySDK = {
        do {
            return try GatewayPaySDK(
                environment: .sandbox,
                baseURL: ContentView.url(env: "GATEWAY_BASE_URL", plist: "GatewayBaseURL"),
                headerPrefix: ContentView.configValue(env: "GATEWAY_HEADER_PREFIX", plist: "GatewayHeaderPrefix")
            )
        } catch {
            fatalError("Invalid gateway configuration: \(error)")
        }
    }()

    /// Reads a scheme environment variable first, then the value from Secrets.xcconfig.
    private static func configValue(env: String, plist: String) -> String? {
        if let value = ProcessInfo.processInfo.environment[env], !value.isEmpty {
            return value
        }
        if let value = Bundle.main.object(forInfoDictionaryKey: plist) as? String,
           !value.isEmpty, !value.hasPrefix("$(") {
            return value
        }
        return nil
    }

    private static func url(env: String, plist: String) -> URL {
        guard let value = configValue(env: env, plist: plist), let url = URL(string: value) else {
            fatalError("Set \(env) in apps/example-ios/Secrets.xcconfig")
        }
        return url
    }

    /// Asks the merchant server for a payment intent. The server sets the price.
    private static func createCheckout() async throws -> String {
        var request = URLRequest(url: url(env: "GATEWAY_MERCHANT_URL", plist: "GatewayMerchantURL").appendingPathComponent("checkout"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(#"{"product":"coffee"}"#.utf8)
        let (data, _) = try await URLSession.shared.data(for: request)
        struct Checkout: Decodable { let clientSecret: String }
        return try JSONDecoder().decode(Checkout.self, from: data).clientSecret
    }

    var body: some View {
        VStack(spacing: 24) {
            Text("Gateway Pay demo")
                .font(.title2)
                .fontWeight(.semibold)

            Text("Pay via Apple Pay.")
                .foregroundStyle(.secondary)

            PaymentButton(disabled: busy) {
                pay()
            }
            .frame(width: 220, height: 44)

            Text(status)
                .font(.system(.footnote, design: .monospaced))
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(Color(.secondarySystemBackground))
                .clipShape(RoundedRectangle(cornerRadius: 8))
        }
        .padding(24)
    }

    private func pay() {
        busy = true
        status = "Contacting merchant server…"

        Task {
            let clientSecret: String
            do {
                clientSecret = try await ContentView.createCheckout()
            } catch {
                await MainActor.run {
                    busy = false
                    status = "Could not start checkout: \(error.localizedDescription)"
                }
                return
            }

            sdk.authorize(PaymentAuthorization(clientSecret: clientSecret)) { result in
                DispatchQueue.main.async {
                    busy = false
                    switch result {
                    case .success(let response):
                        // For display only: the merchant server confirms the order from its webhook.
                        status = "\(response.status.rawValue)  id=\(response.id)"
                    case .failure(let error):
                        status = "[\(error.code.rawValue)] \(error.message)"
                    }
                }
            }
        }
    }
}

struct PaymentButton: UIViewRepresentable {
    let disabled: Bool
    let action: () -> Void

    func makeUIView(context: Context) -> PKPaymentButton {
        let button = PKPaymentButton(paymentButtonType: .buy, paymentButtonStyle: .black)
        button.addAction(UIAction { _ in action() }, for: .touchUpInside)
        return button
    }

    func updateUIView(_ uiView: PKPaymentButton, context: Context) {
        uiView.isEnabled = !disabled && GatewayPaySDK.canMakePayments()
    }
}

#Preview {
    ContentView()
}
