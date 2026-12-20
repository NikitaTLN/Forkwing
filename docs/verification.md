# Verification guide

Run `pnpm check` in a graphical session after following [the setup instructions](../CONTRIBUTING.md). The default suite uses scripted GitHub responses, isolated profiles and the demo. No GitHub write permission is needed.

| Behavior | Examples of coverage |
| --- | --- |
| Access and storage | [Sessions](../tests/session.test.ts), [tab restoration and local logos](../tests/projects.test.ts), [recovery after exit](../tests/recovery.spec.ts) |
| Reading and navigation | [Readers](../tests/reader.test.ts), [permalinks](../tests/links.test.ts), [history](../tests/history.spec.ts), [repository tabs](../tests/projects.spec.ts) |
| Drafts and publication | [Confirmation, permissions and uncertain writes](../tests/publish.test.ts), [connected windows with test accounts](../tests/connected.spec.ts), [line reviews](../tests/review.spec.ts) |
| Interface | [Keyboard and accessibility](../tests/a11y.spec.ts), [layout and theme changes](../tests/layout.spec.ts), [link targets](../tests/links.spec.ts) |

## Optional public reads

With a working network connection and spare GitHub API quota, set the relevant environment variables only for the test process. Leave them unset for offline checks.

- `FORKWING_PUBLIC_TEST=1` enables anonymous reads of a public example in [the REST test](../tests/public.test.ts) and [the window test](../tests/public.spec.ts).
- `FORKWING_LINK_TEST=1` enables a window test that obtains a real public comment URL and opens it directly.

These checks depend on live data, GitHub's anonymous rate limits and public network access. Keep captures of live responses and user data out of the repository.

## Limits

Fixture-based publication tests do not confirm a write to a real GitHub repository. A successful cross-platform package build does not verify launch, Keychain access, signing, notarization or updates on a Mac. Validate a release separately on the target operating system.

## Optional local clients

The preview tests use fixtures for [validation](../tests/agent-local.test.ts), [process behavior](../tests/agent-process.test.ts) and [task authorization](../tests/agent-tasks.test.ts). Set `FORKWING_VERIFY_CLIENTS` to `codex`, `claude` or `both` only to opt in to [installed executable checks](../tests/agent-installed.test.ts). These inspect publisher, version and supported switches. They do not verify account access, billing, eligibility or a live provider response. Read [the local client guide](clients.md) first.
