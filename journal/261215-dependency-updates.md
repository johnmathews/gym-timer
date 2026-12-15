# Routine dependency updates

> Purpose: record how the open Dependabot PRs were landed, how the Docker action majors were proven before merge, and why SvelteKit 3 was left out.

## 1. Request and scope

The request was to update the 19 open Dependabot PRs. The user chose:

- **Routine now:** the 18 within-major bumps, plus the Playwright update from #39.
- **SvelteKit 3 later:** close #28 and file an issue (#49).
- **Docker actions proven on the branch** before merge, since `build-and-push` skips PRs.

## 2. What changed

- **npm:** `npm update --save` within the existing ranges. Every version the Dependabot PRs targeted is met or exceeded (`confirmed`, from `npm ls` per package). Examples: vitest 4.1.12, vite 7.3.8, svelte 5.61.0, adapter-static 3.0.11, SvelteKit 2.70.4.
- **Playwright 1.58 → 1.66**, so both CI jobs moved from `ubuntu-24.04` back to `ubuntu-latest` (#39).
- **Docker actions** pinned to Dependabot's SHAs: setup-qemu v4.4.0, setup-buildx v4.4.1, login v4.6.0, metadata v6.2.0, build-push v7.4.0. Their major release notes list the Node 24 runtime and removed inputs and env vars. This workflow uses none of the removed ones (`confirmed`, read against `docker.yml`).
- **Proving them:** a temporary commit let `build-and-push` run on the PR with `push: false`. It was reverted before merge, so the first real push still happens on `main`.

## 3. The arm64 build hang

- **Confirmed:** on the first PR build with the new actions, the arm64 `npm ci` (run under QEMU) printed nothing for 20 minutes, until the run was cancelled. amd64 finished it in 3 seconds. Locally the same image built in 12 seconds natively and 22 under emulation.
- **Cause, suspected:** one of the three CI changes (the `ubuntu-latest` runner, setup-qemu v4 or buildx v4). Settling it would take more 20-minute runs, and the fix below does not depend on it.
- **Fix:** the Dockerfile's build stage runs on `$BUILDPLATFORM`. Its output is static HTML/JS, so it is built once natively, and only the nginx stage, which copies files, is per-platform. npm never runs under emulation. On the PR build (`push: false`), the image built in 71 seconds; earlier builds on `main` took about 3–4 minutes.
- **Guard:** `build-and-push` has `timeout-minutes: 20`, so a hang fails quickly instead of running for GitHub's six-hour default.

## 4. SvelteKit 3

- #28 failed `npm ci`: adapter-static 3 peers on kit 2. Kit 3 needs Vite 8, vite-plugin-svelte 7 and TypeScript 6+; adapter-static 4 needs kit 3. Moving to kit 3 is a migration, not a bump.
- `npm audit` lists four SvelteKit advisories fixed only in 3.x. None applies at runtime, because the app is prerendered and nginx serves static files: there are no form actions, no `use:enhance` and no remote functions (`strongly supported`, from reading the config and code, not from an exploit test).
- Moving from 2.57.1 to 2.70.4 enters the range of the `query.batch` advisory (>=2.60.1). That feature is unused here.

## 5. What is deliberately not done

- **SvelteKit 3, Vite 8, TypeScript 6+, vitest 5:** left for #49, as one migration.
- **`actions/checkout` and `actions/setup-node`** stay on v4; Dependabot had not proposed newer majors for them.
- **No bisect of the hang** across runner, QEMU and buildx versions: the native build stage makes it moot.
- **The `build-and-push` PR build stays off.** Building on every PR would make PRs slower; it was turned on once, to prove this change.
