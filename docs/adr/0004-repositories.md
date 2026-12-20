---
status: accepted
---

# Keep open repositories and personal marks local

The desktop shell keeps one active repository. Switching tabs flushes the current editor before activating another repository through the main process. A tab stores the location, return path, scroll position and selection in memory. A suspended tab cannot publish in the background. The active account and repository are checked again for each privileged operation.

Store the ordered repository IDs and last selection in the account's encrypted index. For GitHub CLI, keep the names of open public repositories in the same encrypted index so the app can look up public repositories omitted from the affiliated list. A fresh lookup must match the saved ID and public visibility. Private tabs always require a matching entry in the affiliated list. A temporary outage affecting a saved public tab leaves the rest of the account available. Keep its place in the tab order and retry on the next project refresh or login. Only the main process retains the unverified name. The renderer shows the tab and logo only after a successful lookup. A refresh of the current project distinguishes a temporary failure from lost access. A visibility change between listing the projects and resuming the last one requires a fresh selection. A visibility change after a publication preview invalidates the preview. GitHub App sessions restore only repositories included in the installation. Public browsing keeps the tab list for one session. Store a small PNG thumbnail under the numeric account and repository keys. Only the sandboxed renderer reads the chosen image. Erasing local account data also removes the thumbnails. Draft exports omit them.

## Consequences

- Closing a tab preserves saved drafts. Restarting restores the repository list for connected accounts and the sample, but drops navigation history and selection. There is no second live editor writing to the same draft.
- A GitHub portrait request reveals the network address and requested avatar identifier to GitHub. To keep account credentials and arbitrary URLs out of this path, the main process rebuilds a fixed HTTPS URL from a validated identifier, omits credentials, refuses redirects and limits the response to 256 KiB. Missing images fall back to initials. Embedded attachments still need an explicit request.
- A discussion link can reach past the normal activity window. Resolve a missing message by ID and check its parent before displaying it. Keep the explicit external action available when GitHub has the only usable copy.
- The default branch overview groups up to 60 recent commits by local date. It describes a sample of the last four weeks. The paged history and individual commit view give access to older work and identify incomplete patches.
