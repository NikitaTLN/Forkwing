# Website

The public site is [nikitatln.github.io/Forkwing-app](https://nikitatln.github.io/Forkwing-app/). Each page asset lives in [site/](../site/index.html). The source includes the Figtree font and its [license](../site/OFL.txt). No analytics, external scripts, cookies set by the page, credentials or build-time secrets are required.

## Check a change

Open `site/index.html` locally. Check the four views with the mouse, arrow keys, Home and End. Try a narrow window and a wide one, with reduced motion enabled. Make sure full-size images, internal anchors, links and the copy fallback work. Without JavaScript the first screenshot, installation commands and links should remain readable.

Use only screenshots of the fictional sample. Inspect every image for account names, local paths and private material. Check image metadata, inspect `git diff` and run a secret scan before pushing.

## Publish from a reviewed commit

GitHub Pages serves the root of `gh-pages`. Keep `.nojekyll`. Only publish the contents of `site/` from reviewed source. An owner with push access can use a separate local copy checked out at the reviewed `main` commit.

```sh
git fetch origin
git diff --exit-code origin/main -- site
git status --short
git ls-tree -r --name-only origin/main:site
git subtree split --prefix=site origin/main -b publish-site
git diff --exit-code origin/main:site publish-site
git push origin publish-site:gh-pages
```

Use a fresh branch name on later runs. Stop if the tree differs, the checkout is dirty or a push is rejected. Never force-push. Check the Pages deployment, the public HTTPS response and each referenced asset after a push. Confirm that the root contains only static website files.

## Roll back

Revert the website change on a topic branch, verify the site and merge the reviewed correction into `main`. Publish the resulting site tree with the same steps. For a privacy incident, disable Pages immediately, revoke any exposed credentials and use [private reporting](../SECURITY.md). A normal rollback changes the current page and leaves earlier commits in history.
