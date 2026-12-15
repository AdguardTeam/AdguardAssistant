# DEPLOYMENT.md

Production deployment reference for AdGuard Assistant artifacts.

## Table Of Contents

- [Deployment Model](#deployment-model)
- [Release Channels](#release-channels)
- [Deployment Artifacts](#deployment-artifacts)
- [Environment Variables](#environment-variables)
- [Infrastructure Dependencies](#infrastructure-dependencies)
- [External Integrations](#external-integrations)
- [Cutting A Release](#cutting-a-release)
- [Re-running A Release](#re-running-a-release)
- [Rolling Back A Bad Release](#rolling-back-a-bad-release)
- [Error Reporting](#error-reporting)
- [Security Notes](#security-notes)
- [Related Documentation](#related-documentation)

## Deployment Model

The assistant has no long-running production server. Production consists of
static userscript files published to `userscripts.adtidy.org` and the
`@adguard/assistant` package on npmjs.

Deployment is handled by GitHub Actions:

1. **Prepare release** (`prepare-release.yml`, manual) — opens a
   `release-bump/*` PR that finalizes the `[Unreleased]` CHANGELOG.md section
   for the entered tag. The Actions run list shows the requested tag in the
   run name (for example, `Prepare release v4.4.14-beta.0`).
2. **Publish release** (`publish-release.yml`) — runs when the release PR is
   merged (or manually with a `ref` input). It takes the version from the
   first version heading below `[Unreleased]` in CHANGELOG.md, tags the merge
   commit with it, injects the version into `package.json`, builds and tests
   in Docker, then deploys according to the tag:

| Job                  | Beta tag (`v4.4.14-beta.0`)                        | Stable tag (`v4.4.14`)                                      |
| -------------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| `deploy-static`      | module `adguard-assistant-beta`, env `beta-static` | module `adguard-assistant-release`, env `production-static` |
| `deploy-npm`         | skipped                                            | publishes `assistant.tgz` to npm (`latest`), env `npm`      |
| `gh-release`         | prerelease = `true`, release in this repository    | prerelease = `false`, release in this repository            |
| `mirror-and-release` | prerelease = `true`                                | prerelease = `false`                                        |

The job inputs (module names, environments, npm tags) are authoritative in
[`publish-release.yml`](./.github/workflows/publish-release.yml); the table
above summarizes the current wiring. The two channels are mutually exclusive:
a beta tag never touches the release channel or npm, and a stable tag never
touches the beta channel. For this reason a stable release always goes
together with a beta release — see [Cutting A Release](#cutting-a-release).

Deployment jobs are approval-gated: the `beta-static`, `production-static`,
and `npm` environments carry required reviewers (the extensions team), so a
release pauses at each gate until it is approved. The environments have
`prevent_self_review` enabled: the person who started the run (merged the
release PR or dispatched the workflow) cannot approve its gates, so another
member of the team has to. This replaces the manual trigger of the legacy
Bamboo deployment projects for `userscripts.adtidy.org` and `npmjs`. The
environments and their reviewers are managed as code in
`terraform-github` (see `team_extensions.tf` in
https://github.com/AdGuardSoftwareLimited/terraform-github).

Before the deployment gates, the `build` job calls the shared
[`show-release-contents`] action at the end of the job. The action prints
the Release contents / Release notes / Changelog annotations and a
`### Release contents` job summary on the run page, so a reviewer sees
what the release contains before approving `beta-static`,
`production-static`, or `npm`; the approval dialog itself does not show
them. The preview lists `assistant.user.js` and `assistant.meta.js`,
plus `assistant.tgz` on stable tags. Its notes are the same
`release-notes` value as the GitHub Release body, shown as the first 12
content lines followed by `…`: for a stable tag, that value joins the
sections of the betas released since the previous stable release, so a
stable release whose entries are in the beta section is not shown as
empty. An empty notes value is still a passing build: for example the
empty beta section `## [4.4.18-beta.0]` has no entries, so
`release-notes` equals the empty `changelog`; the action writes
`_No changelog entries for this version._` to the summary and prints a
`No release notes` warning instead of the Release notes annotation. The
changelog link uses the tag, which the `tag` job creates before the
build. Because the step belongs to `build`, a failure stops the release
before any deployment starts.

Two GitHub Releases are created for every published version:

- **Private (this repository)** — the release of record, created by the
  `gh-release` job after the deploy jobs succeeded. It is published (not a
  draft) and is not gated by an environment.
- **Public mirror** (`AdguardTeam/AdguardAssistant`) — created by the
  `mirror-and-release` job, which also mirrors the repo (including the tag)
  before creating the release.

Both attach the same assets. Releases are forward-only: the private release
appeared for the first time with the first release after the change; older
versions are not backfilled. Separately, `mirror.yml` mirrors every push to
`master` to the public repo.

## Release Channels

- **Beta**: the `adguard-assistant-beta` Deployer module, served from
  `userscripts.adtidy.org` under the beta path.
- **Release**: the `adguard-assistant-release` Deployer module, served from
  `userscripts.adtidy.org` under the release path; the npm package is
  published as `@adguard/assistant`.

The exact URL templates are defined in
[`scripts/build/meta.settings.js`](./scripts/build/meta.settings.js) and
rendered into the userscript metadata by `scripts/build/meta.template.js` at
build time — change the paths there (then release) rather than editing this
document. With the current settings the URLs are
`https://userscripts.adtidy.org/<channel>/assistant/4.3/assistant.user.js`
and `.../assistant.meta.js`, where `<channel>` is `beta` or `release`. The
`4.3` segment is fixed and does not follow the release version: every release
overwrites the files at the same URL. The dev-channel distribution via GitHub
Pages (`https://AdguardTeam.github.io/AdguardAssistant/...`) is unchanged by
this pipeline and not part of releases.

## Deployment Artifacts

- `assistant.user.js` — the userscript (metadata + bundled runtime).
- `assistant.meta.js` — userscript metadata for update checks.
- `assistant.tgz` — the npm package (stable tags only). It contains the
  embedded builds (`dist/assistant.js`, `dist/self.assistant.js`,
  `dist/assistant.d.ts`) generated at build time; `dist/` itself is a
  git-ignored build artifact and is never committed to the repository.

Both GitHub Releases (the private one and the public mirror) attach
`assistant.user.js` and `assistant.meta.js` (both channels), plus
`assistant.tgz` on stable tags.
The embeddable builds are consumed from npm. (The previous tag-based release
workflow attached `dist/assistant.js` and `dist/self.assistant.js` instead,
and for some time they were also committed back to `master`.)

The release version is parsed from `CHANGELOG.md` by
`tag-from-changelog.yml` and injected into `package.json` at build time with
`npm pkg set`; the stamped `package.json` is never committed.

## Environment Variables

- `CHANNEL_ENV`
    - Required: yes for builds.
    - Used by: `scripts/build/*.config.js` (set by the `dev`/`beta`/`release`
      pnpm scripts).
    - Purpose: selects the build channel (metadata URLs, minification).
    - Example: `RELEASE`.
- `LOCALES`
    - Required: only for locale sync.
    - Used by: `scripts/locales/locales.js`. Not used by deployed runtime.
    - Example: `DOWNLOAD`.
- `TEST_RUN_ID`
    - Required: no.
    - Used by: `Dockerfile` build args in CI to bust the Docker layer cache
      for the lint/test layer.

No runtime environment variables are required after artifacts are published.
The userscript runs entirely in the browser page context.

## Infrastructure Dependencies

- **Static artifact hosting**: `userscripts.adtidy.org` serves beta and
  release userscript files. The URL paths are configured in
  `scripts/build/meta.settings.js`; the Deployer module-to-directory mapping
  is authoritative in the Deployer service.
- **Deployer service**: `deploy-to-static.yml` uploads the `userscript`
  artifact to the `adguard-assistant-beta` / `adguard-assistant-release`
  Deployer modules (`deployer-module` inputs in `publish-release.yml`).
- **npm registry**: `deploy-to-npm.yml` publishes `assistant.tgz` with OIDC
  trusted publishing (`--access public --tag latest`).
- **Public mirror**: `AdguardTeam/AdguardAssistant` receives mirrored code,
  tags, and GitHub Releases; its workflows are disabled by the mirror job.
- **Runners**: jobs run on self-hosted `team-extensions` runners, except the
  npm publish job, which the shared `deploy-to-npm.yml` runs on a
  GitHub-hosted `ubuntu-latest` runner. Builds run inside the multi-stage
  `Dockerfile`. The base image tags are authoritative in the `Dockerfile`
  (`FROM` lines) — keep them in sync with the lockfile.

### Prerequisites For The First Release

The following must exist before the first `publish-release.yml` run; they are
not creatable from this repository and a missing piece fails mid-release,
after the userscript is already deployed:

- **GitHub environments** `beta-static`, `production-static`, and `npm` with
  required reviewers (the extensions team), managed as code in
  `terraform-github` (`team_extensions.tf`). A missing environment is not an
  error: GitHub auto-creates the environment on first reference with no
  protection rules, and deploys silently skip approval — this is exactly what
  happened on the first publish run (AG-58377).
- **npm OIDC trusted publisher** entry for `@adguard/assistant` so
  `deploy-to-npm.yml` can publish without a token.
- **Octopass grant** covering the mirror target
  (`AdguardTeam/AdguardAssistant`) — without it the first mirror push after
  merge fails with `no grant covers repository …`.
- **Deployer module mapping** — verified during the GitHub Actions migration:
  `adguard-assistant-beta` / `adguard-assistant-release` are the same module
  names the legacy Bamboo pipeline deployed through
  (`deploy.sh adguard-assistant-*` in `bamboo-deploy-publisher`), and the live
  `https://userscripts.adtidy.org/{beta,release}/assistant/4.3/assistant.meta.js`
  endpoints resolve and advertise exactly the paths from
  `scripts/build/meta.settings.js`. If the Deployer config for these modules
  ever changes, existing installs silently stop updating — verify after the
  first release by checking the `@version` in the live metadata.

## External Integrations

- **Twosky translation API**: `scripts/locales/locales.js` uses
  `https://twosky.int.agrd.dev` (configured in `.twosky.json`). Not part of
  the release pipeline beyond the `locales:validate-required` build step.
- **Userscript update mechanism**: userscript hosts read `@downloadURL` and
  `@updateURL` from the generated metadata (values from
  `scripts/build/meta.settings.js`).
- **Slack**: success/failure notifications are posted to
  `#adguard-extension-vcs`.

## Cutting A Release

> **Important**: a stable release always goes together with a beta release
> of the same version. A stable tag does not update the beta channel, so
> without the beta release the beta channel stays on an older version.
> Release the beta first (`v4.4.18-beta.0`), then the stable (`v4.4.18`):
> go through the steps below for each tag, one after the other. See
> [Beta And Stable Pair](#beta-and-stable-pair) for the details.

The examples use `v4.4.18` and PR number `20`.

1. Start **Prepare release** with the tag: Actions → *Prepare release* →
   *Run workflow*, or from the command line:

   ```bash
   gh workflow run prepare-release.yml -f tag=v4.4.18
   ```

   The release bot opens a `Release v4.4.18` PR from the
   `release-bump/v4.4.18` branch. The PR changes only CHANGELOG.md.
2. Wait for the PR checks and get one approval.
3. Squash-merge the PR with the title `Release v4.4.18`. An organization
   ruleset rejects commit messages that contain a `#N` reference, so the
   default title that `gh pr merge` generates (`Release v4.4.18 (#20)`) fails.
   Set the title explicitly:

   ```bash
   gh pr merge 20 --squash --subject "Release v4.4.18" --body ""
   ```

   In the web UI, remove `(#20)` from the title if GitHub adds it.
4. The merge starts **Publish release**. Ask another member of the extensions
   team to approve the deployment gates of the run: `production-static` and
   `npm` for a stable tag, `beta-static` for a beta tag. You cannot approve
   the gates of a run you started.
5. Check the result when the run is green:

   - The live metadata shows the new `@version` (replace `release` with
     `beta` for a beta tag):

     ```bash
     curl -s https://userscripts.adtidy.org/release/assistant/4.3/assistant.meta.js | grep @version
     ```

   - For a stable tag, `npm view @adguard/assistant dist-tags` shows the new
     version as `latest`. The registry can take a few minutes to show a
     version after the `deploy-npm` job succeeds.
   - This repository has the release of record (the `gh-release` job):
     https://github.com/AdGuardSoftwareLimited/ext-assistant/releases.
   - The public mirror has the public GitHub Release:
     https://github.com/AdguardTeam/AdguardAssistant/releases.

### Beta And Stable Pair

A tag deploys to one channel, so every stable release takes two releases:
the beta, then the stable.

- Release them one after the other. Both release PRs move the same
  `[Unreleased]` section, so start **Prepare release** for the stable tag
  only after the beta release PR is merged.
- The beta goes first because each release puts its section at the top of
  CHANGELOG.md: this order leaves the stable section above the beta one.
- The beta release takes the `[Unreleased]` entries, so the CHANGELOG.md
  section of the stable release is empty. The GitHub Release description of
  the stable release is not: it joins the sections of the betas released
  since the previous stable release.
- Do not reorder the version sections in a release PR. **Publish release**
  publishes the first version heading below `[Unreleased]`, so a release PR
  with another version on top publishes that version again.
- The two **Publish release** runs do not overlap: the second run stays
  `pending` until the first one finishes.

## Re-running A Release

- **Failed publish pipeline**: Actions → *Publish release* → *Run workflow*
  and set `ref` to the release tag (e.g. `v4.4.14`; the tag job force-retags
  it) or leave empty to publish from `master`. The `resolve` job accepts
  `master` and `vX.Y.Z[-beta[.N]]` refs only — commit SHAs are rejected, so
  use the tag, not the merge commit SHA. Re-running is idempotent **only for
  the tag step** (the tag job force-retags): a full re-run after a failure
  that happened past `deploy-npm` re-executes it, which fails with
  `EPUBLISHCONFLICT` once the version exists (the release actually shipped —
  a red run with a misleading failure notification). Prefer re-running
  individual failed jobs from the run page, within the artifact retention
  window (release-run artifacts are kept for 1 day).
- **Do NOT re-run Prepare release for an existing tag**: `create-release-pr`
  re-patches the CHANGELOG, which is not idempotent (AG-55717) and can
  corrupt `CHANGELOG.md`. Use a different tag or revert the CHANGELOG
  changes manually first.
- **Old tag-based path is gone**: pushing a `v*` tag manually builds and
  releases nothing. The only release path is prepare → merge → publish.
- **Deploy jobs are approval-gated**: re-running `deploy-static` or
  `deploy-npm` (or re-dispatching *Publish release*) starts a fresh
  deployment, which again waits for a reviewer in `beta-static`,
  `production-static`, or `npm` before it runs.

## Rolling Back A Bad Release

- **Userscript channel**: re-run the previous release's `deploy-static` job
  from the previous run page (within the artifact retention window), or
  re-dispatch *Publish release* with the previous tag as `ref`. The version
  is read from CHANGELOG.md at that tag, so the run rebuilds and deploys the
  previous version and leaves the newer tag in place. For a stable tag the
  `deploy-npm` job of that run fails with `EPUBLISHCONFLICT`, because the
  version is already on npm.
- **npm**: `npm deprecate @adguard/assistant@<bad-version> "…"` and publish a
  fixed version if needed.
- **GitHub Releases**: edit or unpublish the release in this repository and
  on the public mirror (`AdguardTeam/AdguardAssistant`). Unpublishing only
  the mirror leaves the private release of record live.

## Error Reporting

No Sentry/Bugsnag-style runtime reporting exists; artifacts are static files.
Pipeline failures are reported to Slack (`#adguard-extension-vcs`) by the
`notify-failure` and `notify-tag-failure` jobs of `publish-release.yml`.

## Security Notes

- No secrets are stored in this repository. Authentication uses short-lived
  Octopass/OIDC tokens (`id-token: write`) minted per job: mirror pushes,
  PR creation, Deployer upload, and npm trusted publishing.
- Local credential files (`.npmrc`, `.env*`) are excluded from the Docker
  build context (`.dockerignore`) so they cannot be baked into image layers.
- The `gh-release` and `mirror-and-release` jobs hold `contents: write`
  (create the releases) and `id-token: write` (`create-gh-release.yml`
  declares it; `mirror-and-release` uses it for the Octopass token of the
  public mirror).
- The `cleanup` job of `cleanup-merged-branch.yml` holds `contents: write`
  to delete the head branch of merged pull requests. It is the reason
  `delete_branch_on_merge` stays disabled: the built-in setting cannot
  preserve release branches, while the shared workflow's keep-list can.
- `ci.yml` runs on `pull_request` on self-hosted runners; the repository is
  private and forks are not expected.

## Related Documentation

- [README.md](./README.md) — Project overview and usage
- [DEVELOPMENT.md](./DEVELOPMENT.md) — Local setup, build, and test
- [AGENTS.md](./AGENTS.md) — Code guidelines and contribution rules
- [CHANGELOG.md](./CHANGELOG.md) — Version history (drives release tags)
- [`show-release-contents`] — Shared release preview action called by the
  build job

[`show-release-contents`]:
  https://github.com/AdGuardSoftwareLimited/ext-shared-actions/tree/master/.github/actions/show-release-contents
