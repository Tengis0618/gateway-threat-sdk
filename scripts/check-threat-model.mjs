// Checks that docs/security/THREAT-MODEL.md stays true to the code:
//   - every threat in the table has a section, and the other way round;
//   - a Mitigated threat names the tests that cover it, in a "Done" line;
//   - every test file, Swift test class and quoted test title it names exists;
//   - an Open threat names its planned test, and an Accepted one its residual risk.
// Run: pnpm check:threat-model. Exits non-zero on any problem.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const doc = readFileSync(join(root, "docs/security/THREAT-MODEL.md"), "utf8");
const problems = [];

function walk(dir) {
    return readdirSync(dir).flatMap((name) => {
        if (["node_modules", "dist", "lib", ".git", ".build", "Pods", ".turbo"].includes(name)) return [];
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : [path];
    });
}
const testFiles = walk(root).filter((f) => /\.test\.tsx?$/.test(f) || /\/Tests\/.*\.swift$/.test(f));
const testFileNames = new Set(testFiles.map((f) => f.split("/").pop()));
const testSource = testFiles.map((f) => readFileSync(f, "utf8")).join("\n");

// Status table rows: | T1 | Threat | Actors | Assets | L | I | Severity | Owner | Status |
const statuses = new Map();
for (const match of doc.matchAll(/^\| (T\d+) \|.*\| (\w+) \|$/gm)) statuses.set(match[1], match[2]);

// Sections: "### T1: Title" up to the next heading.
const sections = new Map();
for (const match of doc.matchAll(/^### (T\d+): .*$/gm)) {
    const start = match.index + match[0].length;
    const next = doc.slice(start).search(/^#{2,3} /m);
    sections.set(match[1], doc.slice(start, next < 0 ? undefined : start + next));
}

for (const id of new Set([...statuses.keys(), ...sections.keys()])) {
    const status = statuses.get(id);
    const body = sections.get(id);
    if (!status) { problems.push(`${id}: has a section but no row in the threats table`); continue; }
    if (!body) { problems.push(`${id}: is in the threats table but has no section`); continue; }

    const done = body.split("\n").filter((line) => line.startsWith("- **Done"));
    if (status === "Mitigated" && done.length === 0) problems.push(`${id}: Mitigated, but no "Done" line names its tests`);
    if (status === "Open" && !/\*\*Test:\*\*/.test(body)) problems.push(`${id}: Open, but no planned "Test" line`);
    if (status === "Accepted" && !/\*\*Residual risk/.test(body)) problems.push(`${id}: Accepted, but no residual risk is recorded`);

    for (const line of done) {
        const files = [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
        const tests = files.filter((name) => /\.test\.tsx?$/.test(name) || /^[A-Z]\w*Tests$/.test(name));
        if (status === "Mitigated" && tests.length === 0 && !/Tests?:/.test(line)) {
            problems.push(`${id}: a "Done" line names no test`);
        }
        for (const name of tests) {
            const base = name.split("/").pop();
            const exists = name.includes("/")
                ? testFiles.some((f) => relative(root, f) === name)
                : testFileNames.has(base) || testFileNames.has(`${base}.swift`) || testSource.includes(`class ${base}`);
            if (!exists) problems.push(`${id}: names ${name}, which doesn't exist`);
        }
        // Quoted test titles, e.g. ("writes nothing to the console during a payment").
        for (const m of line.matchAll(/"([^"]{12,})"/g)) {
            const title = m[1].replace(/…$/, "").replace(/\.\.\.$/, "");
            if (!testSource.includes(title)) problems.push(`${id}: no test is titled "${m[1]}"`);
        }
    }
}

const counts = [...statuses.values()].reduce((acc, s) => ({ ...acc, [s]: (acc[s] ?? 0) + 1 }), {});
console.log(`Threat model: ${statuses.size} threats (${Object.entries(counts).map(([s, n]) => `${n} ${s}`).join(", ")}), ${testFiles.length} test files scanned.`);
if (problems.length > 0) {
    console.error(problems.map((p) => `  ✗ ${p}`).join("\n"));
    process.exit(1);
}
console.log("  ✓ every threat is traced to existing tests or a recorded plan");
