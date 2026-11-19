// Masks secret-shaped values so they never travel in error messages or logs.
// Matches the credential formats the gateway issues and anything sent as a Bearer token.
const PATTERNS: RegExp[] = [
    /\bBearer\s+[A-Za-z0-9_\-.]+/g,
    /\b[A-Za-z0-9]+_[A-Za-z0-9]+_secret_[A-Za-z0-9_\-]+/g,
    /\b(?:sk|whsec|sess)_[A-Za-z0-9_\-]{8,}/g,
];

export function redactSecrets(text: string): string {
    let out = text;
    for (const pattern of PATTERNS) {
        out = out.replace(pattern, (match) => {
            const keep = match.startsWith("Bearer") ? "Bearer " : match.slice(0, match.indexOf("_") + 1);
            return `${keep}[redacted]`;
        });
    }
    return out;
}
