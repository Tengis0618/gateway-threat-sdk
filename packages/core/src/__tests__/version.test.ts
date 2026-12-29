import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SDK_VERSION } from "../http/headers";

// Every published artifact carries the same version, and both SDKs send it in their headers.
const packages = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(packages, path), "utf8");
const packageVersion = (dir: string) => (JSON.parse(read(`${dir}/package.json`)) as { version: string }).version;

describe("SDK version", () => {
    it("is the same in every published package, podspec and header", () => {
        const found = {
            "root": packageVersion(".."),
            "pay-core": packageVersion("core"),
            "pay-web": packageVersion("pay-web"),
            "pay-react-native": packageVersion("pay-react-native"),
            "pay-server": packageVersion("pay-server"),
            "GatewayPaySDK.podspec": /s\.version\s*=\s*'([^']+)'/.exec(read("../GatewayPaySDK.podspec"))?.[1],
            "SDKInfo.swift": /version\s*=\s*"([^"]+)"/.exec(read("pay-ios/Sources/GatewayPaySDK/SDKInfo.swift"))?.[1],
        };
        for (const [where, version] of Object.entries(found)) {
            expect(version, where).toBe(SDK_VERSION);
        }
    });

    it("is the one the installation docs tell people to use", () => {
        for (const doc of ["../Merchant-Doc.md", "pay-react-native/README.md"]) {
            const versions = [...read(doc).matchAll(/(?::tag => 'v|exact: "|Exact Version\*\* `)(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
            expect(versions.length, doc).toBeGreaterThan(0);
            expect(new Set(versions), doc).toEqual(new Set([SDK_VERSION]));
        }
    });
});
