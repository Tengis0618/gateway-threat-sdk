// T5, T9: SDK code must never log, or keep tokens anywhere but memory.
// Scans the source of every package that runs in a browser, app or merchant server.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packages = fileURLToPath(new URL("../../../", import.meta.url));
const roots = ["core/src", "pay-web/src", "pay-react-native/src", "pay-server/src"].map((p) => join(packages, p));

function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return name === "__tests__" ? [] : files(path);
        return /\.(ts|tsx)$/.test(name) ? [path] : [];
    });
}

/** Source with comments removed, so documentation examples don't count. */
function code(path: string): string {
    return readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const forbidden: [string, RegExp][] = [
    ["console output", /\bconsole\.\w+\s*\(/],
    ["localStorage", /\blocalStorage\b/],
    ["sessionStorage", /\bsessionStorage\b/],
    ["IndexedDB", /\bindexedDB\b/],
    ["cookies", /\bdocument\.cookie\b/],
];

describe("SDK source hygiene", () => {
    const all = roots.flatMap(files);

    it("finds the SDK sources", () => {
        expect(all.length).toBeGreaterThan(10);
    });

    it.each(forbidden)("never uses %s", (_what, pattern) => {
        const offenders = all.filter((f) => pattern.test(code(f))).map((f) => f.slice(packages.length));
        expect(offenders).toEqual([]);
    });
});
