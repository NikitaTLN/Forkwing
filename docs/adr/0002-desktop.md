---
status: accepted
---

# Keep the desktop profile and GitHub requests local

The development build uses a sandboxed Electron window and a typed preload. Privileged work runs in the main process so that one owner can serialize the encrypted SQLite profile, the current account and each write. This keeps the first client usable without a server or a checkout and lets the signed-in GitHub CLI handle browsing without exporting its credentials.

## Consequences

A fixed REST transport and the CLI now share a request interface that the offline tests can replace. CPU-heavy work can still delay main-process events. Bound response sizes, page long discussions and diffs, measure responsiveness with real projects and revisit the utility process if the main window stalls.

GitHub CLI can change active accounts between a check and a write. Ask for explicit native permission to use the named account's token for one publication. Verify the identity and perform the write using the same in-memory credential. This exposes a potentially broad credential to the privileged process during that operation. Declining preserves read access and local drafts. Support the GitHub App installation route for narrower permissions.

Record an intended submission locally before dispatch. A crash or ambiguous response leaves enough evidence to reconcile the result. This costs a local write and can require a manual check, especially when GitHub only acknowledges part of a review. Replaying a timed-out submission automatically risks a duplicate.

The Windows trial and a cross-packaged Mac app do not settle the [native Mac trial](../verification.md#limits) or distribution decision.
