/** Sent as `<prefix>-Version`. Keep in step with the package versions; `version.test.ts` checks it. */
export const SDK_VERSION = "0.1.0";

export const DEFAULT_HEADER_PREFIX = "X-Pay";

export interface HeaderOptions {
    credential?: string;
    idempotencyKey?: string;
    headerPrefix?: string | undefined;
}

export function buildHeaders(opts: HeaderOptions = {}): Record<string, string> {
    const prefix = opts.headerPrefix ?? DEFAULT_HEADER_PREFIX;
    return {
        "Content-Type": "application/json",
        "Accept": "application/json",
        ...(opts.credential !== undefined && { "Authorization": `Bearer ${opts.credential}` }),
        ...(opts.idempotencyKey !== undefined && { "Idempotency-Key": opts.idempotencyKey }),
        [`${prefix}-Gateway`]: "@Gateway/pay-core",
        [`${prefix}-Version`]: SDK_VERSION
    };
}
