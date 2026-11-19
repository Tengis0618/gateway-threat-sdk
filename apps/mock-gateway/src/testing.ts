// Helpers for running the SDKs against an in-process mock gateway.
import type { MockGateway } from "./app";

export interface InProcessFetchOptions {
    /** Sent as the Origin header, the way a browser would. */
    origin?: string;
}

/** A fetch that routes every request to the mock's Hono app without opening a port. */
export function inProcessFetch(gateway: MockGateway, options: InProcessFetchOptions = {}): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);
        const headers = new Headers(init?.headers);
        if (options.origin && !headers.has("Origin")) headers.set("Origin", options.origin);
        // jsdom's AbortSignal isn't accepted by Node's Request, and nothing here needs it.
        const { signal: _signal, ...rest } = init ?? {};
        return gateway.app.request(url, { ...rest, headers });
    }) as typeof fetch;
}

export interface FaultOptions {
    /** Which requests to break. */
    match: (url: URL, init: RequestInit | undefined) => boolean;
    /** How many matching requests to break. Defaults to 1. */
    times?: number;
}

/**
 * Lets the gateway process a matching request, then loses the response, as when a connection
 * drops after the payment was committed. Used to test that retries and status lookups resolve
 * to the real result instead of paying twice.
 */
export function dropResponseAfterCommit(inner: typeof fetch, options: FaultOptions): typeof fetch & { dropped: number } {
    let remaining = options.times ?? 1;
    const wrapped = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        const response = await inner(input, init);
        if (remaining > 0 && options.match(url, init)) {
            remaining -= 1;
            wrapped.dropped += 1;
            throw new TypeError("Network connection lost after the request was sent");
        }
        return response;
    }) as typeof fetch & { dropped: number };
    wrapped.dropped = 0;
    return wrapped;
}

export { createMockToken, type MockOutcome } from "./tokens";
export { createTestMerchant } from "./config";
