---
status: accepted for the separate development preview
---

# Use installed vendor clients for single issue questions

The first GitHub client needs no coding agent. A separate application identity and profile let someone try a restricted question-and-answer workflow without moving existing private work. Start only from an issue after a user action.

## Decision

Use the vendors’ supported command-line interfaces. [Codex non-interactive mode](https://developers.openai.com/codex/noninteractive/) provides JSON events for one ephemeral run. [Claude Code print mode](https://code.claude.com/docs/en/headless) returns a JSON result. Richer interfaces such as [Codex app-server](https://developers.openai.com/codex/app-server/) are useful for ongoing conversations, login management and interactive tools. This feature needs one input and one answer. A narrow, fixed set of arguments keeps account management and session routing inside the vendor tool.

A typed [main-process controller](../../src/main/assistant/tasks.ts) binds the request to a session, numeric repository, issue, verified executable and one-use preview. GitHub access is checked through the same service as a normal refresh. Validate the selected project, visibility, issue and optional source again after native confirmation. Reject a changed executable or prompt. Stop on project or account change, revocation, publication, window close or explicit cancellation. Discard late results and recheck access before releasing an answer.

## Trust boundaries

- [Installation checks](../../src/main/assistant/installed.ts) resolve known locations or a file selected in a native picker. Check the OS signature before asking for a version. Windows requires a valid Authenticode signature and the expected vendor name. On macOS require the Apple trust anchor, the vendor team and the CLI identifier. See [Anthropic's installation checks](https://code.claude.com/docs/en/setup), [OpenAI's Mac allowlist](https://help.openai.com/en/articles/20001159-how-to-add-openai-apps-to-your-macos-application-allowlist) and [Codex signing](https://github.com/openai/codex/blob/main/.github/scripts/macos-signing/README.md).
- [Local file access](../../src/main/assistant/checkout.ts) reads literal Git metadata to check the selected checkout. It never invokes Git or reads hooks. The native picker supplies the file path. The preview can contain its relative name and text. A secret-pattern filter is a precaution. It cannot authorize disclosure or reliably identify every secret.
- [Launch](../../src/main/assistant/cli.ts) uses a fixed executable and argument vector, an empty temporary working directory, a small environment allow-list, piped input, a bounded result and a timeout. No shell, API keys, token forwarding, proxy overrides or provider credential reads by Forkwing. The vendors handle authentication. Comply with [Anthropic’s conditions](https://code.claude.com/docs/en/legal-and-compliance) before use or distribution.
- Codex receives [documented execution options](https://developers.openai.com/codex/cli/reference/) for read-only access, ephemeral execution, no user configuration and no subagents. Disable shell execution, web search, integrations and project instructions. Claude Code uses [restricted and safe modes](https://code.claude.com/docs/en/cli-reference), an empty built-in tool set, strict MCP selection and disabled session persistence. These controls are version-dependent. Administratively managed policies can still apply.
- The [renderer](../../src/renderer/assistant.tsx) receives only the data needed for selection, preview and the final text. It cannot specify an executable path, environment, arguments, working directory or a publication command through the task API. Answer text has no active markup. Only an explicit append changes the local draft. Publishing still follows the [GitHub decision](0002-desktop.md).

## Trade-offs

The task cannot edit a checkout, run project commands, push a branch, open a pull request or act in the background. The provider can still process the selected material. Forkwing does not store a task transcript. It cannot retract a delivered prompt, ensure that a provider never logs data, guarantee account eligibility or protect a machine already controlled by an attacker.

Test adapters replace native selection, approval and provider replies only in isolated test bundles. Keep actual subscription requests, live GitHub writes, commercial compliance and native Mac launch as separate release checks.
