# Contributing to Forkwing

Start with the [sample](README.md#run-the-sample). It works without a GitHub connection. Keep a second copy of any important local drafts before testing development builds. A build from source can share a profile with another build of the same application.

## Set up

1. Install Git, Node.js 24.14 or later and pnpm 10.22.0. Use a graphical session on Windows or macOS.
2. Clone your fork and create a topic branch from the branch you plan to change. Check the email in your Git configuration before you commit. Use a [GitHub no-reply address](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address) if you want to keep your personal address private.
3. Run `pnpm install --frozen-lockfile` and then `pnpm dev`. The sample needs no OAuth registration, secret, personal access token or provider login.
4. For a change that needs GitHub, follow the [connection guide](docs/github.md). Use a test repository you control. Never run untrusted code under an account that can access private work.

## Commands

| Command | Result |
| --- | --- |
| `pnpm dev` | Build and open the desktop window. |
| `pnpm build` | Bundle the main process, preload, renderer and dependency notices into `dist/`. |
| `pnpm check` | Type-check, run unit tests, rebuild and exercise Electron with isolated profiles. |
| `pnpm exec vitest run tests/projects.test.ts` | Check account and tab restoration in isolation. |
| `pnpm exec playwright test tests/projects.spec.ts` | Exercise tabs against an existing build. |
| `pnpm package` | Create a local development package for the host platform and architecture. |

The tests use synthetic data by default. See [verification](docs/verification.md) for opt-in network checks and limitations. Local packages have no distribution signature or notarization. Never attach profiles, exports, build directories, traces or private screenshots to a public report.

## Make a change

- Keep repository content untrusted. Use the [typed contract](src/shared/contract.ts) for privileged work and keep authentication material out of renderer data.
- Preserve explicit preview and confirmation for GitHub writes. Keep draft text when a write fails or cannot be confirmed.
- Exercise both layouts, keyboard navigation and a narrow window for UI changes. Use only the fictional sample for screenshots.
- Run `pnpm check` and `git diff --check`. Review files and author metadata before pushing a branch. Include a focused regression test for behavior changes.
- In the pull request describe what someone can do, how to try it, what passed and what you could not verify. Keep optional agent work on the preview branch.

Use the [security policy](SECURITY.md) for sensitive reports. Use the [website guide](docs/site.md) for changes to GitHub Pages.
