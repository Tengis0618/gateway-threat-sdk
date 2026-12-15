import type { ZodType } from "zod";
import { GatewayError, ErrorCode } from "../types/error";

export function validate<T>(schema: ZodType<T>, input: unknown): T {
    const result = schema.safeParse(input);
    if (!result.success) {
        const messages = result.error.issues.map((e) => `${e.path.map(String).join(".")}: ${e.message}`).join("; ");
        throw GatewayError.validation(messages);
    }
    return result.data;
}

/**
 * Checks a gateway response. A response that doesn't match the contract is treated as a
 * failure, never trusted partially.
 */
export function validateResponse<T>(schema: ZodType<T>, input: unknown, what: string): T {
    const result = schema.safeParse(input);
    if (!result.success) {
        const fields = [...new Set(result.error.issues.map((e) => e.path.map(String).join(".") || "(root)"))].join(", ");
        throw new GatewayError(ErrorCode.Internal, `The gateway returned an invalid ${what} (${fields})`);
    }
    return result.data;
}
