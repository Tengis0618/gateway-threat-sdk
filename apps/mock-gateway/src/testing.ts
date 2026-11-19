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

export { createMockToken, type MockOutcome } from "./tokens";
export { createTestMerchant } from "./config";
