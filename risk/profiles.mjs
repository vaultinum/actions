// What makes a change risky, per repository. Seeded from the "Hot spots" of the review guides; the paths were checked against each default branch.
// Rules look at changed files that are not tests. The risk of a pull request is the highest level among the rules it hits.
const high = (path, reason) => ({ path, level: 'high', reason });
const critical = (path, reason) => ({ path, level: 'very-high', reason });
// the patch is needed: an added export is harmless, a changed or removed one breaks consumers
const removedExport = (consumers) => ({ path: /^src\//, on: 'removed', text: /^\s*export\s/, level: 'high', reason: `Exported symbol changed or removed (${consumers} consumers)` });
const removedModel = (path) => ({ path, on: 'removed', text: /\S/, level: 'high', reason: 'Model or collection definition changed or removed: consumers and stored data may break' });

const DEFAULT = {
  rules: [
    high(/^\.github\/(workflows|actions)\/|(^|\/)action\.ya?ml$|(^|\/)Dockerfile[^/]*$|(^|\/)docker-compose[^/]*\.ya?ml$/, 'CI, image or deployment definition'),
    { path: /(^|\/)(package\.json|Cargo\.toml|pom\.xml)$/, level: 'medium', reason: 'Dependencies or scripts changed' },
  ],
  textRules: [
    // not preceded by "." or a word character, so regex.exec( is ignored
    { path: /\.(?:[cm]?[jt]sx?|java)$/, text: /(?<![.\w])(?:exec|execSync)\(|\b(?:child_process|childProcess|cp)\.exec(?:Sync)?\(|\beval\(/, level: 'high', reason: 'Shell or eval call added' },
    { path: /(^|\/)(package\.json|pom\.xml)$/, text: /SNAPSHOT/, level: 'high', reason: 'SNAPSHOT version pinned' },
  ],
  companions: [],
};

const REPOS = {
  // shared libraries
  'vaultinum-api': { rules: [critical(/(^|\/)store\/Collections\.ts$/, 'Firestore collection names: renaming moves data')], textRules: [removedExport('~16'), removedModel(/^src\/(model|store)\//)] },
  'vaultinum-kys-api': { rules: [critical(/(^|\/)store\/collections\.ts$/, 'Firestore collection names: renaming moves data')], textRules: [removedExport('many'), removedModel(/^src\/(models|store)\//)] },
  'vaultinum-core': { textRules: [removedExport('~13')], rules: [critical(/^src\/(middlewares|services\/auth)\/|commands\.helper\.ts$/, 'Authentication middleware or shell helper used by every backend')] },
  'vaultinum-kys-core': { rules: [
    critical(/^src\/middlewares\//, 'Audit authorization middleware'),
    critical(/insight-query/, 'Cypher query building: injection risk'),
    high(/audit-insight/, 'Insight export and deletion in Neo4j'),
  ] },
  'vaultinum-web-back-core': { rules: [
    critical(/^src\/(strategies\/login|middlewares)\/|invitation|billing|stripe|payment|mfa|totp/i, 'Login, MFA, invitations or billing: multi-tenant security'),
    high(/^src\/api\//, 'Public routes of a shared library'),
  ] },
  'vaultinum-sdk': {
    rules: [
      critical(/^src\/common\/sdk\/(services\/(auth|auth-verification-code|payment)\/|login-providers\/|hooks\/useHasAccountRights|.*feature-access)/, 'Authentication, access rights or payment'),
    ],
    textRules: [removedExport('many')],
    companions: [
      { when: /^src\/vaultinum\//, needs: /^src\/evidency\//, level: 'medium', reason: 'Changed for the vaultinum brand only: does evidency need it too?' },
      { when: /^src\/evidency\//, needs: /^src\/vaultinum\//, level: 'medium', reason: 'Changed for the evidency brand only: does vaultinum need it too?' },
    ],
  },
  'vaultinum-ai-core': { textRules: [removedExport('many')] },
  'structure-analyzer': { rules: [high(/^src\/model\//, 'File classes ripple into kys-api and kys-insight-finder')] },
  // backends
  'kys-backend': {
    rules: [critical(/^src\/middlewares\/|audit-member|data-room|docker-registry|stripe|webhook/i, 'Audit authorization, data room, registry proxy or payments')],
    companions: [{ when: /^src\/api\/.*\.ts$/, needs: /^swagger\.yaml$/, level: 'high', reason: 'A router changed without swagger.yaml' }],
  },
  'kys-analyser': { rules: [
    critical(/file-system\.file\.service|^src\/auth\/|^src\/common\/middleware|archiv/i, 'Shell commands on customer files, authentication or destructive archiving'),
    high(/insight-finder\.analyser\.service|prompt/i, 'Spawns the scanner, or changes a prompt'),
  ] },
  'git-fetcher': { rules: [critical(/(^|\/)(services\/git\.service|guards\/)/, 'Clones customer repositories: command injection and authentication')] },
  'git-log-parser': { rules: [high(/^src\//, 'File names come from customer repositories and reach git commands')] },
  'kys-functions': { rules: [critical(/(firestore|storage)\.rules$|firestore\.indexes\.json$|^functions\/src\/api\/(auth|register|api-key|admin|payment|white-label-domain|account-invitation)/, 'Security rules, indexes or authentication endpoints')] },
  'trust-api': { rules: [critical(/Auth|XStream|Keystore|KeyStore|release\.sh$|sonar\.yml$|^local\/configuration/, 'Authentication, deserialization, keystore, release script or CI on a self-hosted runner')] },
  'vaultinum-kys-mcp': { rules: [
    critical(/^src\/(api|services)\/oauth\//, 'OAuth flow with known weaknesses'),
    high(/^src\/tools\/.*(update|create|archive|mute|delete)[\w-]*\.tool\.ts$/, 'Tool that writes data on behalf of the user'),
  ] },
  'vaultinum-kys-cli': {
    rules: [high(/^src\/launcher\//, 'Downloads and runs release binaries')],
    textRules: [{ path: /\.rs$/, text: /\bunsafe\b|\.unwrap\(\)|\.expect\(/, level: 'high', reason: 'unsafe, unwrap or expect added' }],
  },
  'vaultinum-osint': { rules: [high(/^src\/api\/admin\.ts$/, 'Admin router')] },
  'kys-ai-expert': { rules: [high(/^src\/services\/token\//, 'Impersonates the technical user')] },
  // frontends
  'kys-web-app': {
    rules: [
      high(/(^|\/)hocs\/with(MFA|NDA)Check|^(vercel|middleware)\.ts$/, 'Security gate, rewrites, CSP or IP restriction'),
      { path: /(firestore|storage)\.rules$/, level: 'medium', reason: 'Emulator-only rules: the real ones are in kys-functions' },
    ],
    textRules: [{ path: /^package\.json$/, text: /"@vaultinum\/vaultinum-sdk"/, level: 'high', reason: 'SDK version bump: read its changelog for breaking changes' }],
  },
  'account-web': { rules: [
    critical(/^src\/.*(auth|login|register|password|mfa|totp|sso|rights?|billing|stripe)/i, 'Authentication, access rights or billing'),
    high(/^middleware\.ts$/, 'IP restriction and API rewrite'),
  ] },
  'vaultinum-ops-console': { rules: [critical(/^backend\/src\/(middlewares\/|api\/auth)|audit-model-sync/, 'Authentication or the destructive sync between environments')] },
  'kys-admin-app': { rules: [] },
  // engine and operations
  'kys-insight-finder': { xxl: 2000, rules: [high(/(^|\/)Dockerfile\.base$|^src\/migrations\/|plugin\.modes/, 'Image tooling, revision migration or on-premise plugin split')] },
  'actions': { rules: [critical(/^\.github\/workflows\/|(^|\/)action\.ya?ml$/, 'Every repository pinned to this workflow is affected')] },
  'vaultinum-scripts': { rules: [
    high(/^src\/scripts\/migration\//, 'Migration run against real data'),
    critical(/(remove|delete|purge|drop)[\w-]*\.ts$/i, 'Destructive script'),
  ] },
};

export function profileFor(name) {
  const repo = REPOS[name] ?? {};
  return {
    xxl: repo.xxl,
    rules: [...DEFAULT.rules, ...(repo.rules ?? [])],
    textRules: [...DEFAULT.textRules, ...(repo.textRules ?? [])],
    companions: [...DEFAULT.companions, ...(repo.companions ?? [])],
    known: name in REPOS,
  };
}
