# Forkwing Preview

This branch adds an optional question about one GitHub issue using your own official Codex or Claude Code installation. The app keeps its settings, connections and drafts separate from [Forkwing Desktop](https://github.com/NikitaTLN/Forkwing-app).

**Read the [local client guide](docs/clients.md) before sending a question.** A local executable can transmit approved material to its provider. Review the selected data, sharing policy, account terms and possible charges. Use the sample to try the GitHub client without a provider.

[Explore the layouts](https://nikitatln.github.io/Forkwing-app/) · [GitHub guide](docs/github.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

![A review request and the author's example in the fictional Lumen project](site/media/sheet.png)

## Run the sample

This repository contains a development build. Use Git, [Node.js](https://nodejs.org/) 24.14 or newer and [pnpm](https://pnpm.io/installation) 10.22.0.

```sh
git clone --single-branch --branch preview/local-clients https://github.com/NikitaTLN/Forkwing-app.git
cd Forkwing-app
pnpm install --frozen-lockfile
pnpm dev
```

Choose **Try a sample project**. Open the request about keeping tabs after a restart. Read the example, select a line, write a reply and switch to another project with **+**. Return to the first tab to pick up your draft. Both sample repositories are fictional and work offline after installation.

## Work with GitHub

| To do this | In Forkwing |
| --- | --- |
| Keep several projects open | Use **+** or Ctrl+T (⌘T on Mac). Switch with Ctrl+Tab. On Overview, select the project mark to set a local logo. |
| Find your next review | **For me** collects requests, assignments and mentions for a connected account. |
| Read a discussion | Paste a link to a GitHub comment in search. Use the timestamp to focus it, or copy its permalink. |
| Inspect a change | Open **PRs** for a review, or choose the default branch on **Overview** for commit history and patches. |
| Publish a reply | **Preview reply** shows the target and text. **Publish reply** sends it. A formal review has a separate preview and confirmation. |

**Saved locally · Not published** means that the text stays on your device. There is no background delivery. If a submission is unconfirmed, check GitHub before retrying.

[Sheet](site/media/sheet.png) uses a sidebar. [Index](site/media/index.png) keeps navigation at the bottom. Both layouts support light and dark themes. Select **Browse a public repository** for anonymous read-only access. Connect through GitHub CLI or a GitHub App you control to work with private projects or send changes. See [setup, permissions and recovery](docs/github.md).

## Which branch?

- **main** contains Forkwing Desktop 0.1.1. It needs no agent or API key.
- [**preview/local-clients**](https://github.com/NikitaTLN/Forkwing-app/tree/preview/local-clients) contains Forkwing Preview 0.2.1. It uses a separate local profile. See the [integration decision](docs/adr/0003-local-clients.md) for its constraints.

## Development

[Build and test](CONTRIBUTING.md) · [What is covered](docs/verification.md) · [How access works](docs/adr/0002-desktop.md) · [Local tabs and logos](docs/adr/0004-repositories.md) · [Website](docs/site.md)

Forkwing is available under the [MIT license](LICENSE). Dependencies retain their respective licenses. The website bundles [Figtree under the SIL Open Font License](site/OFL.txt). Forkwing is an independent project.
