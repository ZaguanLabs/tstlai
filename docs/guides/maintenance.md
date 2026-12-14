# Package maintenance and releases

## Validation

Use Node 20.19+, 22.13+ or 24+ for development. The npm package retains
its Node 20 runtime target. Dependencies of node-html-parser 9 declare
Node 20.19+ and can cause installation failures with strict engine checks
on earlier Node 20 releases.

Run `npm ci` and `npm run validate` before releasing. Validation includes type
checking, lint (including React hook rules), regression tests, a build, and an
isolated consumer check of the actual npm tarball.

The tarball check installs runtime dependencies without React, loads the public
server APIs from both CommonJS and native ESM, compiles the shipped declarations,
and verifies that importing the CLI does not execute it. It then installs React
and checks the client exports and legacy import paths. Temporary consumers are
removed after the check. These installation checks require registry access.

CI runs on pushes to `main` and pull requests, with Node 20, 22, and 24 crossed
with React 18.3.1 and 19.3.1. Node 20 remains in the compatibility matrix because
it is the existing runtime minimum; use a maintained LTS release for deployments.
The publishing job uses Node 24. See the [Node release schedule](https://nodejs.org/en/about/previous-releases).

Run `npm audit` to review the dependency tree. CI checks production dependencies
for high and critical findings. Dependabot opens grouped dependency and Actions
update PRs.

### Dependency compatibility

- OpenAI 6, jsdom 29 and lint-staged 16 keep the Node 20 CI job working. Newer major releases require Node 22 or later.
- TypeScript 6 matches the peer ranges of ts-jest and typescript-eslint. Compilation uses Node16 module resolution and still emits CommonJS.
- The React lint configuration targets the oldest supported React API. The browser test environment loads jsdom through Node so its ES module dependencies work across Jest's supported runtimes.
- npm overrides select glob 14 and minimatch 11 in the Jest and test-exclude dependency trees. Revisit these when their upstream ranges include patched versions. Check test discovery and coverage with `npm test -- --runInBand --coverage` when changing them.

## Package entry points

| Import                                                             | Purpose                                                                                                          |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `tstlai`                                                           | Core API and the legacy `integrations` namespace; React loads only when its `AutoTranslate` property is accessed |
| `tstlai/core`                                                      | Core API with no React references                                                                                |
| `tstlai/server`                                                    | Core API and server adapters, including Next route handlers; no React references                                 |
| `tstlai/express`, `tstlai/fastify`, `tstlai/astro`, `tstlai/remix` | Individual server adapters                                                                                       |
| `tstlai/browser`                                                   | Framework-free `translatePage` with a standalone ES module in `dist/browser.mjs`                                 |
| `tstlai/client`                                                    | React providers, hooks, and `AutoTranslate`; preserves the `use client` directive                                |
| `tstlai/next`, `tstlai/integrations`                               | Existing mixed server/client entry points retained for compatibility; require React                              |
| `tstlai/integrations/next-intl`                                    | Server message adapters                                                                                          |
| `tstlai/cli`                                                       | Importable generation API; the executable still runs through `npx tstlai`                                        |
| `tstlai/languages`                                                 | Language metadata and normalization helpers                                                                      |

CommonJS output remains supported by `require()` and native ESM `import`.
For bundlers, prefer explicit server and client entry points so optional React
code is outside the server dependency graph. No application API migration is
required for the existing working imports.

Run `npm run build` to create the CommonJS files, declarations, and standalone
browser module. The TypeScript watcher covers the CommonJS files and declarations.
Use `npm run build:browser` to refresh the ES module separately.

## Publishing

`.github/workflows/release.yml` runs on a published GitHub release. It checks that
the tag is exactly `v` plus the package version, validates the package, audits
runtime dependencies, and publishes with provenance. Update both `package.json`
and `package-lock.json` before creating a new version tag.

### Stage an existing release for approval

If direct publication failed, check `npm view tstlai versions --json` first.
For an unpublished version, run **Publish to NPM** manually from `main`
and enter the GitHub release tag. For example, to stage version 1.4.0, run

```sh
gh workflow run release.yml --ref main -f tag=v1.4.0
```

The manual run checks out the published tag, repeats validation, and runs
`npm stage publish` with provenance. It leaves the public version unchanged
until a maintainer opens **Staged Packages** in their npm account settings,
checks the version, tag and SHA-1 against the workflow log, and selects
**Approve** with 2FA. See [npm's staging guide](https://docs.npmjs.com/staged-publishing/).
Rerunning the original release event will retry direct publication.

### Authentication

The workflow supports npm trusted publishing and retains the existing `NPM_TOKEN`
secret as a fallback. npm tries OIDC first and can fall back to traditional token
authentication. Staging works with the default trusted publisher permissions.
Direct releases require **Allow npm publish** for the trusted publisher.

To enable trusted publishing for this package in npm's package settings, select
GitHub Actions and register:

- Organization: `ZaguanLabs`
- Repository: `tstlai`
- Workflow filename: `release.yml`
- Environment: leave empty (this workflow does not declare an environment)

Verify a successful trusted publish before removing the token fallback. See
[npm's trusted publishing instructions](https://docs.npmjs.com/trusted-publishers/)
for the account configuration and required CLI versions. The workflow installs
npm 11 and grants `id-token: write` to the publishing job.
