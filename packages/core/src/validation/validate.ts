import type { ZodSchema } from "zod";
import { GatewayError, ErrorCode } from "../types/error";

export function validate<T>(schema: ZodSchema<T>, input: unknown): T {
    const result = schema.safeParse(input);
    if (!result.success) {
        const messages = result.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ");
        throw GatewayError.validation(messages);
    }
    return result.data;
}

/**
 * Checks a gateway response. A response that doesn't match the contract is treated as a
 * failure, never trusted partially.
 */
export function validateResponse<T>(schema: ZodSchema<T>, input: unknown, what: string): T {
    const result = schema.safeParse(input);
    if (!result.success) {
        const fields = [...new Set(result.error.errors.map((e) => e.path.join(".") || "(root)"))].join(", ");
        throw new GatewayError(ErrorCode.Internal, `The gateway returned an invalid ${what} (${fields})`);
    }
    return result.data;
}
