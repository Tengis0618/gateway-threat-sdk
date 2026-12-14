// Fails when a package we publish has a high or critical advisory in its runtime dependencies.
// Example apps and dev tooling are reported but don't fail the check; their accepted
// exceptions are recorded in docs/security/DEPENDENCIES.md.
// Run: pnpm check:audit, after pnpm install (pnpm only reports dependency paths for an
// installed workspace). Needs network access to the npm registry.
import { spawnSync } from "node:child_process";

const SHIPPED = ["packages/core", "packages/pay-web", "packages/pay-react-native", "packages/pay-server"];
const BLOCKING = new Set(["high", "critical"]);

const run = spawnSync("pnpm", ["audit", "--prod", "--json"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
let report;
try {
    report = JSON.parse(run.stdout);
} catch {
    // Fail closed: an audit that didn't run is not a clean audit.
    console.error("pnpm audit did not return a report.");
    console.error(run.stderr.trim());
    process.exit(2);
}
if (report.error) {
    console.error(`pnpm audit failed: ${report.error.summary ?? JSON.stringify(report.error)}`);
    process.exit(2);
}

const blocking = new Map();
const other = new Map();
for (const advisory of Object.values(report.advisories ?? {})) {
    for (const finding of advisory.findings) {
        if (finding.paths.length === 0) {
            // Without paths we can't tell whether a published package is affected, so fail closed.
            console.error(`pnpm audit gave no dependency paths for ${advisory.module_name}. Run pnpm install first.`);
            process.exit(2);
        }
        for (const path of finding.paths) {
            const root = path.split(">")[0].trim();
            const shipped = SHIPPED.includes(root);
            const target = shipped && BLOCKING.has(advisory.severity) ? blocking : other;
            const key = `${advisory.severity} ${advisory.module_name}@${finding.version} (${advisory.github_advisory_id ?? advisory.url}), fixed in ${advisory.patched_versions}`;
            if (!target.has(key)) target.set(key, new Set());
            target.get(key).add(root);
        }
    }
}

const describe = (map) => [...map].map(([key, roots]) => `  ${key}\n    via ${[...roots].sort().join(", ")}`).join("\n");

if (other.size > 0) {
    console.log(`${other.size} advisories outside the published packages' runtime dependencies (not blocking):`);
    console.log([...other.keys()].map((k) => `  ${k}`).join("\n"));
}
if (blocking.size > 0) {
    console.error(`\n${blocking.size} high or critical advisories in published packages:\n${describe(blocking)}`);
    process.exit(1);
}
console.log("\nNo high or critical advisories in the published packages' runtime dependencies.");
