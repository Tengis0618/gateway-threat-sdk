import { describe, expect, it } from "vitest";
import { APPLE_PAY_NETWORK_MAP, toApplePayNetwork } from "../applepay/request";

describe("Apple Pay network names", () => {
    it.each([
        ["visa", "visa"],
        ["mastercard", "masterCard"],
        ["amex", "amex"],
        ["discover", "discover"],
        ["interac", "interac"],
        ["jcb", "JCB"],
        ["unionpay", "chinaUnionPay"],
        ["mada", "mada"],
        ["elo", "elo"],
    ])("maps %s to %s", (network, expected) => {
        expect(toApplePayNetwork(network)).toBe(expected);
    });

    it("has exactly one entry per SDK network", () => {
        expect(Object.keys(APPLE_PAY_NETWORK_MAP).sort()).toEqual(
            ["amex", "discover", "elo", "interac", "jcb", "mada", "mastercard", "unionpay", "visa"],
        );
    });
});
