# Security and privacy

## Report a security problem

Use [Report a vulnerability](https://github.com/NikitaTLN/Forkwing-app/security/advisories/new) to contact the maintainers privately. Include the branch or version, operating system, expected behavior, observed impact and a minimal example using invented data. Wait for a private channel if reporting is unavailable. Keep sensitive details out of public issues, discussions and pull requests.

Never send a token, account file, local profile, export, diagnostic log, private repository name or real customer material. If a credential was exposed, revoke or rotate it at the provider before discussing cleanup. Removing a local copy cannot undo disclosure.

## Development builds

- Use the latest source on `main` for the GitHub client. The separate `preview/local-clients` branch is experimental. There are no signed production installers from this project yet.
- Review dependencies, permissions and the branch before running code. A development build can read the application profile under your OS account. A modified build or compromised machine can expose data.
- The [sample](README.md#run-the-sample) needs no credentials. Anonymous browsing sends requests to GitHub. Authenticated access uses GitHub CLI or a GitHub App. For the smallest set of repositories and permissions, use an installation you control.
- An explicit GitHub CLI publication approval lets the main process request the selected account's credential for one submission. It can carry broader permissions than that operation. See [the connection guide](docs/github.md) for the full flow.
- The desktop app encrypts saved account details, tabs, logos, drafts and pending work with OS-backed Electron storage. Some metadata remains readable locally. An exported JSON file contains **plain text**. Store it privately. Use a protected OS account and disk encryption.
- Author portraits can contact GitHub's avatar service. Following an external link reveals information to its destination. Review the prompt before opening it.
- The preview can send text and a selected file to an external provider via its official client. Local execution does not imply local inference. Read the [preview guide](https://github.com/NikitaTLN/Forkwing-app/blob/preview/local-clients/docs/clients.md) and check the sharing policy before using it.

## Contributing safely

Use the test transport and synthetic examples. Inspect the complete staged diff, filenames, screenshots and commit author metadata. Run a secret scanner before pushing. Secret detection cannot guarantee that private data is absent. Never place secrets in the repository, a website asset, the renderer bundle or a release package.
