/// The SDK's version, sent in the `X-Sdk-Version` and `<prefix>-Version` headers.
/// Keep it in step with the podspecs and package versions; `version.test.ts` in pay-core checks them all.
public enum SDKInfo {
    public static let version = "0.1.0"
}
