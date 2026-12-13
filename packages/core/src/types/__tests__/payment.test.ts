import { describe, expect, it } from "vitest";
import { isSuccessfulPayment } from "../payment";

describe("isSuccessfulPayment", () => {
    it.each([
        ["AUTHORIZED", true],
        ["CAPTURED", true],
        ["PENDING", false],
        ["DECLINED", false],
        ["FAILED", false],
    ] as const)("%s → %s", (status, expected) => {
        expect(isSuccessfulPayment(status)).toBe(expected);
    });
});
