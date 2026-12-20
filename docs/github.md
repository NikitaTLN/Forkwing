# Using GitHub in Forkwing

Open Forkwing and choose the level of access you need. Forkwing works with GitHub.com and keeps one active account at a time.

| Start here | What happens |
| --- | --- |
| **Try a sample project** | Open two fictional Lumen projects. The sample reader makes zero GitHub requests. You can save local work and preview actions. |
| **Browse a public repository** | Paste an owner and repository, an issue URL or a pull request URL. Requests are anonymous. GitHub limits the number of reads. |
| **Connect GitHub → GitHub CLI** | Use the account already signed in to the installed CLI. Review the identity and choose a project. |
| **Connect GitHub → GitHub App** | Use a registration you control, installed on selected repositories. Approve access on GitHub in the browser. |

## If you have GitHub CLI

Install [GitHub CLI](https://cli.github.com/) at its standard location. Run `gh auth login` in your terminal if needed. You can use `gh auth status` to check which account is active and `gh auth switch` to change it. Restart Forkwing if you installed the CLI while the app was open.

The app checks Program Files on Windows and the usual Homebrew and system directories on Mac. Browsing uses [`gh api`](https://cli.github.com/manual/gh_api) for GitHub.com. GitHub CLI handles authentication for reads. Existing permissions may include private repositories. Choose the GitHub App route to restrict access to specific installations.

Publishing requires a separate system prompt. **Allow once and publish** lets Forkwing request the previewed account's credential through [`gh auth token --user`](https://cli.github.com/manual/gh_auth_token) for that submission. The main process checks the identity against GitHub and uses the same credential for checks and the write to `api.github.com`. It never saves the CLI token or sends it to the interface. The token can have broader permissions and a longer lifetime than this one operation. **Cancel** keeps the draft. If your CLI lacks account selection, update it or use the GitHub App.

## If you want a GitHub App

1. Open [GitHub App settings](https://github.com/settings/apps). Use a registration you control or a registration your organization approves. Enable **Device Flow**. Forkwing needs no webhook or hosted callback.
2. Select repository permissions below. Start with read access. Request write access only for work you plan to publish. Install the app on the relevant account and select the repositories. An organization may need to approve the installation.
3. Enter the registration's **public Client ID** in Forkwing. Keep the private key, client secret, passwords and tokens out of this field. A maintainer can set the public client ID at build time with `FORKWING_CLIENT_ID`.
4. Choose **Continue to GitHub**. Follow the [device authorization flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app#using-the-device-flow-to-generate-a-user-access-token) at [github.com/login/device](https://github.com/login/device). Only enter a code from a connection you just started. Verify the app, account and permissions on GitHub.
5. Return to Forkwing. Check your username, then select a repository. If the project is missing, check installation access and organization approval. Use **Refresh projects** after a permission change.

| GitHub App repository permission | What it unlocks |
| --- | --- |
| Metadata, read | Project name, visibility and branch |
| Contents, read | Files, README, releases and commit comparisons |
| Issues, read or write | Issue lists and discussions, or creating issues, replying and triaging |
| Pull requests, read or write | Changes, reviews and line discussions, or submitting feedback |
| Actions, read | Workflow runs and jobs |
| Checks and Commit statuses, read | Checks associated with a specific commit |

GitHub applies both user and installation permissions. Some actions need a repository role such as triage access. [GitHub's endpoint permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps) are authoritative. A missing permission can leave one section unavailable while the rest of the project works. After user-token expiry, reconnect through GitHub. The desktop app does not keep a private key or refresh token.

## Repository tabs

Choose **+** or use `Ctrl+T` (`⌘T` on Mac) to open another repository. Use `Ctrl+Tab` and `Ctrl+Shift+Tab` to cycle, or `Ctrl+W` (`⌘W`) to close the active tab when several are open. With a tab focused, use the arrows to move, Enter to switch and Delete to close. Closing a tab preserves its drafts.

The active window keeps each open tab's navigation, scroll position and editor selection. The sample and connected accounts can restore open repositories after restart. A connected account must still have access. Anonymous tabs last for the current session. GitHub CLI accounts can also reopen public repositories outside their own projects. A temporarily unavailable tab stays hidden until you choose **Refresh projects** in the project picker or sign in again. Its position and drafts are preserved.

Select the mark beside the project title on **Overview** to choose, replace or remove a local logo. Use a PNG, JPEG or WebP of up to 4 MB. Only the 128 × 128 thumbnail is stored. This does not change repository settings on GitHub.

## Find and review work

- **Overview** opens the selected project. Use **For me** to find open review requests, mentions and assignments in connected projects. Each reason includes up to 100 results. GitHub's search index can lag.
- Press `/` to search by title, number or GitHub link. Press `Esc` to go back. `Ctrl+,` or `⌘,` opens Appearance. `Ctrl+R` or `⌘R` refreshes the current project.
- Select the branch on **Overview** to browse the [commit history](https://docs.github.com/en/rest/commits/commits). The graph uses the most recent 60 commits from the default branch and groups the last four weeks by local calendar day. Select a commit to inspect its message and file patches. A missing or truncated patch can be checked in the original on GitHub.
- Paste a link to a comment, PR review or line reply in search. Forkwing focuses the target and shows nearby activity. Use the timestamp to focus a message, the quotation button to append a passage, the chain to copy its GitHub link, or the external arrow to open the original after confirmation. A link to another repository checks access first.
- Open a change to see the author's explanation and check results. Select **Load author image** to request a supported GitHub-hosted attachment. Other images and recordings can be opened in the browser after checking the destination. An author example may be older than the current revision.
- Under **View code**, choose a changed file or **Since last review**. Select a line number or use the arrow keys and Enter to start a line comment. Suggestions apply to the new side. A thread reply is published independently of your review. **Viewed** is a private reading mark for a file revision.
- Use **Preview** to check the destination, account, audience, text and effect. Choose **Show exact source** to inspect Markdown and hidden comments. Text that looks like HTML starts in source view. After GitHub confirms a review you return to your original list. Approving leaves the merge to the repository's normal process.

Visible change rows in the selected project load check summaries for the listed revision. Anonymous access limits automatic lookups to the first four changes on a page. When a search or cross-project row has no revision, **Open for checks** takes you to the change. Missing results are never counted as a pass.

## Post a comment

1. In an issue, type under **Reply to the discussion**. In a PR, choose **Reply**. For a formal decision or inline comments, choose **Review** instead. The two drafts are separate.
2. **Saved locally · Not published** confirms a local save. Nothing is queued for later delivery. Select **Preview reply** or **Preview review** to check the destination, account, audience and exact text.
3. Use **Publish reply** for a discussion, or the final decision button for a review. A thread reply has its own confirmation. GitHub CLI users also see a native permission prompt. **Keep editing** preserves the draft. The demo and read-only connections cannot publish.

## Work that stays on the device

Drafts are saved as you type. Open **Drafts** in the toolbar to resume a review, discussion reply or line reply in its own editor. If GitHub cannot load a saved draft's destination, you can still copy the local text from Drafts while connected to the same account. Escape clears a populated search field or leaves the editor before navigating back. Sample, anonymous and connected work use separate spaces. Connecting an account does not promote an anonymous draft to a publishable one. If storage is unavailable, keep the window open, unlock system storage and retry the save.

Forkwing stores a SQLite profile under the app's local user data directory. Account details, connection data, drafts, review progress and unconfirmed submissions are encrypted with [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage). Numeric profile keys, the public client ID, the resume flag and appearance settings are accessible locally. OS account access and a trusted device are still required. Repository responses stay in memory.

On a new Windows profile, the first save can take about ten seconds while Electron writes the protected profile information. Wait for **Saved locally · Not published** before treating a draft as saved. If Windows cannot finish preparing storage, keep the app open and retry. Copying only the SQLite file to another computer does not transfer the ability to open it. Use the export option before leaving a machine.

Use the account menu to switch accounts or sign out. You can keep drafts encrypted for the same identity, export them to a new **unencrypted JSON file** and remove local data, or remove drafts without exporting. Protect exports like source code. The app does not import these files. Removing local data also clears repository logos and open tabs. The JSON file contains no logos or tab history. Signing out clears the app's connection. GitHub CLI stays signed in independently. Revoke a GitHub App from your GitHub settings if you also want to end its authorization.

## If an update is unconfirmed

Open the item and choose **Check GitHub**. This only reads. Forkwing looks for a new matching object or the expected issue state. Incomplete reads before or after a submission, missing line comments or ambiguous matches leave the draft available for manual verification. Compare the original on GitHub before clearing the warning. Remove any already-published text from the draft before sending again. Forkwing never automatically repeats a write.

A new commit pauses review submission. Inspect it, keep the text, review the decision and reattach any moved line comments. The app checks account, permissions and revision again before sending. GitHub can still change between the checks and the request.
