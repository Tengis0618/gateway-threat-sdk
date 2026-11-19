// Runs the shared contract cases. packages/pay-ios runs the same file, so both SDKs agree.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { authorizeOptionsSchema, merchantSessionSchema, paymentResponseSchema } from "../schemas";
import { formatMinorUnits } from "../../currency";

interface Case { name: string; value: unknown }
interface Group { valid: Case[]; invalid: Case[] }
const cases = JSON.parse(
    readFileSync(fileURLToPath(new URL("../../../../../fixtures/contract/cases.json", import.meta.url)), "utf8"),
) as Record<string, Group> & { amountFormat: { amount: number; currency: string; expected: string }[] };

const schemas = {
    merchantSession: merchantSessionSchema,
    paymentResponse: paymentResponseSchema,
    authorizeOptions: authorizeOptionsSchema,
};

describe.each(Object.entries(schemas))("contract: %s", (group, schema) => {
    it.each(cases[group]!.valid.map((c) => [c.name, c.value]))("accepts %s", (_name, value) => {
        expect(schema.safeParse(value).success).toBe(true);
    });
    it.each(cases[group]!.invalid.map((c) => [c.name, c.value]))("rejects %s", (_name, value) => {
        expect(schema.safeParse(value).success).toBe(false);
    });
});

describe("contract: amountFormat", () => {
    it.each(cases.amountFormat.map((c) => [c.amount, c.currency, c.expected]))("%s %s → %s", (amount, currency, expected) => {
        expect(formatMinorUnits(amount as number, currency as string)).toBe(expected);
    });
});
