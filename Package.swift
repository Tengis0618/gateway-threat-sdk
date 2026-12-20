// swift-tools-version:6.0
// Lets apps add the SDK by repository URL: .package(url: "https://github.com/Tengis0618/gateway-threat-sdk", from: "0.1.0").
// The SDK lives in packages/pay-ios, which has its own Package.swift with the tests; keep the two in step.
import PackageDescription

let package = Package(
    name: "GatewayPaySDK",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [
        .library(name: "GatewayPaySDK", targets: ["GatewayPaySDK"])
    ],
    targets: [
        .target(
            name: "GatewayPaySDK",
            path: "packages/pay-ios/Sources/GatewayPaySDK"
        )
    ],
    swiftLanguageVersions: [.v5]
)
