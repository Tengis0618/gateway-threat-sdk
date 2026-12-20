import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Published type declarations must not change global types: a second declaration of
// ApplePaySession clashes with @types/applepayjs in apps that compile with skipLibCheck off.
const packages = fileURLToPath(new URL("../../../", import.meta.url));
const published = ["core/src", "pay-web/src", "pay-react-native/src", "pay-server/src"];

function declarationFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === "__tests__" ? [] : declarationFiles(path);
        return path.endsWith(".ts") ? [path] : [];
    });
}

describe("public types", () => {
    it("don't augment or redeclare globals", () => {
        for (const file of published.flatMap((dir) => declarationFiles(join(packages, dir)))) {
            expect(readFileSync(file, "utf8"), file).not.toMatch(/declare global/);
        }
    });
});
