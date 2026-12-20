# Ask about one issue in Forkwing Preview

Forkwing Preview 0.2 is a separate development build for trying local clients. Forkwing 0.1 contains the GitHub client alone. The applications use separate profiles. Existing drafts, preferences and GitHub connections stay in the app where you created them.

A local client runs on your computer. It can send your question and the selected material to its provider over the network. The provider may retain the request under your account settings and bill you for it. Check your organization's sharing rules first.

## Before you start

Install the vendor's official, unmodified executable and sign in through that client outside Forkwing. Use the same operating system account for the CLI and the app.

| Client | Supported version range in this build | Setup |
| --- | --- | --- |
| Codex | 0.179.0 through 0.x | [Installation](https://developers.openai.com/codex/cli/) and [authentication](https://developers.openai.com/codex/auth/). Run `codex login`. |
| Claude Code | 2.1.353 through 2.x | [Installation](https://code.claude.com/docs/en/setup) and [conditions for use in products](https://code.claude.com/docs/en/legal-and-compliance). Run `claude auth login`. |

**Claude Code requires an additional check.** Confirm that this use is covered by Anthropic’s Commercial Terms or another applicable agreement with Anthropic. A working subscription alone cannot establish that. The app asks before checking the executable and again before sending. The checkbox records your confirmation for that task. It cannot accept an agreement for you. Product maintainers must verify the required agreement and conditions before distributing a build that runs Claude Code.

Forkwing does not offer a vendor sign-in, read agent authentication files, copy provider credentials, install a CLI or route requests through a Forkwing service. The executable uses its own login, policies and usage limits. Check the active provider account in that client. It can differ from your GitHub identity.

## Try a task

1. Open a GitHub **issue** in a public or connected repository. In **Reply to the discussion**, choose **Ask a local agent**. The sample project and pull requests have no agent action.
2. Select the installed client and choose **Check**. If discovery fails, use **Choose executable…** and select the signed native program. Forkwing checks common installation folders, mise, native Codex package locations and absolute directories on the desktop app’s PATH. It skips relative paths, the working directory, script wrappers and shims. The desktop environment can differ from a terminal. On Windows, restart the app after changing PATH. On macOS, Finder can have a different PATH from the terminal. Use **Choose executable…** for a custom location. For npm installations, choose the native binary inside the platform package. An unsupported copy does not stop the search for another signed installation.
3. Enter a question such as “Which detail is missing from this report?” By default, Forkwing includes the repository name, issue number and current title. The discussion and your private draft stay out of the request.
4. Optionally select **Include the issue description**. To add one local file, select its checkout, then choose a source or Markdown file inside it. Selecting the checkout alone adds no file. The client runs in a new temporary directory.
5. Choose **Preview task**. Inspect the complete text Forkwing intends to pass on standard input, including its instructions, the issue information and any selected file. Review the entire scrollable area. **Edit task** lets you change the input. **Send** opens an additional system confirmation with **Cancel** selected by default.
6. Only **Send once** permits an attempt. Keep the computer awake. **Stop task** ends the local process. It cannot retract text already delivered to the provider. The process has a five-minute limit. Nothing retries automatically.
7. Read the plain-text answer. **Close answer** discards it. **Append to local draft** adds it below your existing text. You can edit or remove it. Only the [separate GitHub publication flow](github.md) can publish a reply.

## Limits and recovery

| If you see… | What to do |
| --- | --- |
| Client not found, signature not verified or version unsupported | Check the reason shown. Use the official installer. Check the executable's publisher and version. On Windows choose `codex.exe` or `claude.exe`. A shim named after the CLI will fail verification. |
| Checkout rejected | Choose a local Git checkout with a single literal `origin` for this repository on GitHub.com, using HTTPS or Git over SSH. Linked worktrees must point back to the same checkout. Includes, URL rewrites and ambiguous configuration are rejected. |
| File rejected | Choose one ordinary UTF-8 source or Markdown file up to 32 KiB. Hidden paths, links, certain credential filenames, unsupported extensions and binary content are excluded. The [allow-list](../src/main/assistant/checkout.ts) is intentionally short. |
| Credentials detected | Remove the sensitive text. The check recognizes some common secrets and can miss others. Always read the preview before sending code or a private issue. |
| Input too large | Shorten the question, omit the description or choose a smaller file. The question is limited to 4,000 characters and the full UTF-8 input to 96,000 bytes. |
| Something changed | Reopen the issue or choose the updated client and preview again. A preview is single-use and expires after five minutes. |
| The client failed | Check your sign-in, plan, network and managed policies in the official client. A provider may count an attempt even if no answer was displayed. |
| GitHub access changed | Reconnect or refresh access. Forkwing rechecks GitHub before revealing a result. It discards the answer if it cannot verify access. Existing reply text follows the [draft recovery rules](github.md). |

The preview is the text supplied by Forkwing. Vendor system instructions, administrator settings, account context, service metadata and provider logging can apply independently. A temporary folder and tool restrictions reduce exposure. They do not create an operating-system sandbox. Use this build only on a trusted host with trusted vendor installations. See the [integration decision](adr/0003-local-clients.md) and [verification record](verification.md).
