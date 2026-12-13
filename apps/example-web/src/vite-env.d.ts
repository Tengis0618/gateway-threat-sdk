
/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_GATEWAY_ENVIRONMENT?: string;
    readonly VITE_GATEWAY_BASE_URL?: string;
    readonly VITE_GATEWAY_HEADER_PREFIX?: string;
    readonly VITE_MERCHANT_URL?: string;
    readonly VITE_SIMULATE_APPLE_PAY?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
