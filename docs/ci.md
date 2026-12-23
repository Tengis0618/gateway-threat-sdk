# Continuous integration

What runs on GitHub, what each check protects, and the one-time repository setup it needs. Threat IDs refer to [security/THREAT-MODEL.md](security/THREAT-MODEL.md).

## The workflows

All live in `.github/workflows/`. Every action is pinned to a full commit SHA with its version in a comment, every workflow starts with read-only permissions, and checkouts don't keep the token.

| Workflow | Runs on | What it checks | Fails when |
|---|---|---|---|
| `ci.yml` → **JS** | push to `main`, every pull request | `pnpm install --frozen-lockfile`, `pnpm build`, then lint, typecheck and every JS test, on Node 22 and 24 | Any of those fails, or the lockfile doesn't match `package.json` |
| `ci.yml` → **Repository checks** | same | `scripts/check-threat-model.mjs`, `scripts/check-pinned-actions.sh` | A threat names a test that doesn't exist (all T-items), or an action isn't pinned to a SHA (T14) |
| `ios.yml` | push to `main` and pull requests touching `packages/pay-ios`, the root `Package.swift` or `GatewayPaySDK.podspec`, the RN bridge or `fixtures` | `swift test` on macOS, an iOS Simulator build of `GatewayPaySDK`, a build of the root `Package.swift`, and `pod lib lint --quick` on the root podspec. It doesn't compile the RN bridge | Any of those fails |
| `codeql.yml` | push to `main`, every pull request, Mondays | CodeQL `security-extended` queries for JavaScript/TypeScript and Swift | Results appear under Security → Code scanning; a pull request shows new alerts |
| `audit.yml` | push to `main`, every pull request, daily | `scripts/check-audit.mjs`: `pnpm audit --prod`, judged on the published packages only | A published package has a high or critical advisory in its runtime dependencies (T14); see [security/DEPENDENCIES.md](security/DEPENDENCIES.md) |
| `dependency-review.yml` | every pull request | Dependencies the pull request adds or changes | A new or changed dependency has a high or critical advisory (T14) |
| `secret-scan.yml` | every push and pull request | gitleaks over the full history, with `.gitleaks.toml` | A secret-shaped value appears in any commit (T15) |
| `identifier-check.yml` | every push and pull request (not forks) | `scripts/check-identifiers.sh` over tracked files, every commit and every commit message | A banned identifier appears anywhere (T15) |

`.github/dependabot.yml` opens weekly update pull requests for npm packages and for the actions themselves, grouped to keep the noise down. Its 14-day cooldown means it only proposes releases that have been public for two weeks, the same rule used when choosing versions by hand.

## Setup, step by step

Do these once, in the repository's **Settings**, before or right after the workflows first land on `main`.

### 1. Allow the actions

Settings → Actions → General:

1. **Actions permissions:** "Allow all actions and reusable workflows", or the stricter "Allow … and select non-…" with these allowed: `actions/*`, `github/codeql-action/*`, `pnpm/action-setup@*`, `gitleaks/gitleaks-action@*`.
2. **Workflow permissions:** "Read repository contents and packages permissions". Each workflow asks for anything more itself, and only CodeQL needs more (`security-events: write`).
3. Leave "Allow GitHub Actions to create and approve pull requests" **off**.
4. **Fork pull request workflows:** require approval for first-time contributors.

### 2. Add the identifier list as a secret

The identifier check needs the list of names that must never appear in the repository, such as a former client's name, hosts or team IDs. **Never commit this list**: it would publish the names it exists to keep out.

1. Settings → Secrets and variables → Actions → **New repository secret**.
2. Name: `IDENTIFIER_DENYLIST`.
3. Value: one entry per line. Entries are matched as plain text, ignoring case.
4. Save. The script never prints entries, and GitHub masks them in logs too.
5. Add it again under Settings → Secrets and variables → **Dependabot**, with the same name and value. Runs that Dependabot starts can only read Dependabot secrets, so without this every Dependabot pull request fails the identifier check.

Without the secret, the check fails rather than passing silently. Pull requests from forks skip it, because GitHub gives them no secrets; the run on `main` after merging still checks them.

To run it locally before pushing:

```bash
IDENTIFIER_DENYLIST="$(cat ~/private/identifier-denylist.txt)" scripts/check-identifiers.sh
```

Keep that file outside the repository.

### 3. Turn on the security features

Settings → Code security:

1. **Dependency graph:** on (needed by dependency review and Dependabot).
2. **Dependabot alerts:** on.
3. **Dependabot security updates:** on.
4. **Secret scanning** and **Push protection:** on. GitHub's own scanner complements gitleaks and blocks a push that contains a known provider's secret.
5. **Private vulnerability reporting:** on.
6. **Code scanning:** if "Default setup" is on, switch it **off**. `codeql.yml` is an advanced setup, and GitHub won't run both.

### 4. Check the first runs

1. Push the branch and open a pull request.
2. In the **Actions** tab, confirm each workflow ran: CI (two JS jobs and Repository checks), iOS (only if Swift files changed), CodeQL (two jobs), Dependency review, Secret scan and Identifier check.
3. If CodeQL's Swift job fails while building, read its log first: it builds with `swift build` on `macos-15`, and the Xcode version on GitHub's image can differ from yours.

### 5. Protect `main`

After the workflows have run once on a pull request, their check names can be selected. Settings → Rules → Rulesets → New branch ruleset, targeting `main`:

1. **Require a pull request before merging**, with **required approvals set to 0**. GitHub doesn't let you approve your own pull request, so with a single maintainer any higher number blocks every merge. Raise it to 1 when there is a second maintainer. Leave the bypass list empty, so the rules apply to everyone.
2. **Require status checks to pass**, and add these eight:
   - `JS (Node 22)` and `JS (Node 24)`
   - `Repository checks`
   - `Analyze (javascript-typescript)`
   - `No high or critical advisories in published packages`
   - `Block vulnerable dependencies`
   - `gitleaks`
   - `No banned identifiers`
3. Don't make the macOS jobs (`Swift tests and iOS build`, `Analyze (swift)`) required. The iOS job only runs when Swift files change, and a required check that never runs blocks the merge; both also wait on GitHub's macOS runners, which can be short of capacity. Check them before merging instead.
4. **Block force pushes** and **restrict deletions**.
5. Leave "Require branches to be up to date before merging" off. With several Dependabot pull requests open, it would mean rebasing each one after every merge.

### 6. Protect release tags

Swift Package Manager, CocoaPods and the User Guide's download links all resolve a release by its tag, so a published tag must never move. Settings → Rules → Rulesets → New tag ruleset, targeting `v*`:

1. **Restrict updates**, **restrict deletions** and **block force pushes**.
2. Leave **Restrict creations** off, so a new release can still be tagged.

If a release is wrong, publish a new version instead of moving the tag. Creating the release is covered in [Developer-Doc.md §15](../Developer-Doc.md#15-releasing).

## Running the same checks locally

```bash
pnpm install --frozen-lockfile && pnpm build
pnpm turbo run lint typecheck test
pnpm check:threat-model
pnpm check:audit
scripts/check-pinned-actions.sh
gitleaks git . --config .gitleaks.toml --redact
```

From `packages/pay-ios`:

```bash
swift test
```

To lint the workflow files themselves, install [actionlint](https://github.com/rhysd/actionlint) and run `actionlint` from the repository root.

## Maintaining the workflows

- **Updating an action:** let Dependabot do it, or resolve the new tag yourself with `git ls-remote --tags https://github.com/<owner>/<repo>.git '<tag>^{}'` and replace both the SHA and the version comment. `check-pinned-actions.sh` rejects tags.
- **Adding a workflow:** start from `permissions: contents: read`, pin every action, set `persist-credentials: false` on checkout, and add a `timeout-minutes`.
- **Node versions:** CI tests Node 22 and 24, matching the `node >=22.12.0` floor in `package.json`. When the floor moves, update the CI matrix, the `engines` fields and the tsup `target`s together.
