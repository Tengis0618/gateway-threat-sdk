import { GatewayError } from "./types/error";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isLoopbackHost(hostname: string): boolean {
    return LOOPBACK.has(hostname.toLowerCase());
}

/**
 * Credentials only travel over HTTPS. Plain HTTP is allowed for loopback addresses, so local
 * development against the mock gateway works. A relative path is allowed in a browser page
 * that is itself served over HTTPS (Apple Pay requires that anyway) or from loopback.
 */
export function assertSecureBaseUrl(baseUrl: string): void {
    if (baseUrl.startsWith("/") && !baseUrl.startsWith("//")) {
        const location = (globalThis as { location?: { protocol: string; hostname: string } }).location;
        if (location && (location.protocol === "https:" || isLoopbackHost(location.hostname))) return;
        throw GatewayError.validation("A relative baseUrl is only allowed on an HTTPS page");
    }

    let url: URL;
    try {
        url = new URL(baseUrl);
    } catch {
        throw GatewayError.validation("baseUrl is not a valid URL");
    }
    if (url.username || url.password) {
        throw GatewayError.validation("baseUrl must not contain credentials");
    }
    if (url.protocol === "https:") return;
    if (url.protocol === "http:" && isLoopbackHost(url.hostname)) return;
    throw GatewayError.validation("baseUrl must use HTTPS; plain HTTP is only allowed for localhost");
}

// Apple Pay's merchant validation hosts: apple-pay-gateway.apple.com, its regional pods
// (apple-pay-gateway-nc-pod1.apple.com …), the China hosts (cn-apple-pay-gateway…) and the
// sandbox hosts (apple-pay-gateway-cert.apple.com …).
const APPLE_PAY_VALIDATION_HOST = /^(cn-)?apple-pay-gateway(-[a-z0-9]+(-[a-z0-9]+)*)?\.apple\.com$/;

/** True only for an HTTPS URL on one of Apple Pay's merchant validation hosts. */
export function isApplePayValidationUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password && !url.port
            && APPLE_PAY_VALIDATION_HOST.test(url.hostname);
    } catch {
        return false;
    }
}
