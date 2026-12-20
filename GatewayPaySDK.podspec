# At the repository root so that `pod 'GatewayPaySDK', :git => …, :tag => …` finds it.
# The same sources are the Swift package in packages/pay-ios and in the root Package.swift.
Pod::Spec.new do |s|
    s.name = 'GatewayPaySDK'
    s.version = '0.1.0'
    s.summary = "Apple Pay SDK Gateway"
    s.homepage = "https://github.com/Tengis0618/gateway-threat-sdk"
    s.license = { :type => "Apache-2.0"}
    s.author = { "Gateway Pay SDK contributors" => "114012170+Tengis0618@users.noreply.github.com" }
    s.platform = :ios, "15.0"
    s.source = { :git => "https://github.com/Tengis0618/gateway-threat-sdk.git", :tag => "v#{s.version}" }
    s.source_files = 'packages/pay-ios/Sources/GatewayPaySDK/**/*.{swift,h,m}'
    s.swift_version = "5.9"
    s.frameworks = 'PassKit', 'Foundation'
end