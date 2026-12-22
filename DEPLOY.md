# Put FRYZ online: website + app updates

Repository: `https://github.com/mailfoodistics-ai/Fryzz.git`

This guide puts the landing page online and gives the app an update link.
After setup, two things happen on their own:

- You change the landing page, push the code, and the website shows the new page.
- You run `scripts/release.sh`, and every phone shows an "update ready" bar on the next open.

---

## Which script raises the version?

Only `scripts/release.sh` raises the version and the version code.

`scripts/update-phone.sh` keeps the version as it is. So a USB install does not
move the version ahead of GitHub. The update bar compares the phone with the
newest GitHub release, and it stays correct.

---

## Part 1: One-time setup

You need the GitHub CLI (`gh`) at https://cli.github.com.

1. Log in with an account that can push to `mailfoodistics-ai/Fryzz`:

```bash
gh auth login
```

2. Open Git Bash in the `fryz` folder and connect the remote:

```bash
cd "C:/Users/Mujahid Islam Khan/Downloads/fryz"
git init
git branch -M main
git remote add origin https://github.com/mailfoodistics-ai/Fryzz.git
git add .
git commit -m "FRYZ app and website"
git push -u origin main
```

> If the push says "Permission denied" or 403, your GitHub account can read the
> repo but not write to it. The repo owner must add you as a collaborator with
> write access, or the owner must push.

The repository is **public**. Free GitHub Pages needs a public repository.

---

## Part 2: Put the website online (updates on every push)

1. Open the repo → **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push the project, or run the workflow by hand: **Actions → Deploy website → Run workflow**.
4. When "Deploy website" turns green, the site is at the URL shown on that run, usually:

```
https://mailfoodistics-ai.github.io/Fryzz/
```

5. The download button points at a fixed file name in the newest release:
   `https://github.com/mailfoodistics-ai/Fryzz/releases/latest/download/fryz.apk`
   One tap starts the download. Do not rename the asset in a release, or the
   button breaks.

Every push that changes `landing/` publishes the site again. The link stays the same.

---

## Part 2b: Vercel (optional second host)

The page lives in `landing/`, not in the repo root. A plain Vercel import
serves the root, finds no `index.html` there, and shows **404 NOT_FOUND**.

`vercel.json` in the repo root fixes this:

```json
{ "outputDirectory": "landing" }
```

If the site still shows 404, open the Vercel project and check:

1. **Settings → Build and Deployment → Root Directory** is empty (the repo root).
2. **Framework Preset** is **Other**.
3. **Build Command** is empty. The page needs no build.
4. **Deployments → Redeploy** after the push.

---

## Part 3: Put the APK online (app updates)

The app reads the **latest GitHub Release**. Each release carries the APK.

```bash
bash scripts/release.sh "Fixed printer paper size. Smaller app."
```

The script:

1. Checks that this folder has a git remote and that your login can push to it.
2. Raises `version` and `versionCode` in `app.json`.
3. Builds the release APK into `releases/fryz-<version>.apk`.
4. Creates release `v<version>` on GitHub with the APK attached.
   The release notes start with `versionCode: N`, so the app compares build numbers.

After it finishes, commit the new version file:

```bash
git add app.json
git commit -m "Release <version>"
git push
```

---

## Part 4: The phone update check

The release link is built into the app (`src/data/appUpdates.ts`):

```
https://api.github.com/repos/mailfoodistics-ai/Fryzz/releases/latest
```

You do not type it on the phone. Open **More → App updates** and tap
**Check for updates**. The screen shows only the installed version and that button.

After this, the app checks that link when it opens, at most once in 6 hours.
If a newer version is there, a dark bar shows at the top: "Version X is ready. Tap to update."

- Tap the bar → **Download and install**.
- Android asks once: allow FRYZ to install apps. Then tap **Install**.
- Sales data on the phone stays.

The app has the `REQUEST_INSTALL_PACKAGES` permission for this install step.

---

## Part 5: Everyday loop

**Rule: every app change gets a release.** After you change the app, run
`bash scripts/release.sh "notes"` and push `app.json`. Then every phone sees
the new version. Do not install a USB build that has no release behind it.

| You want to change | Do this | Result |
| --- | --- | --- |
| Website text or design | Edit `landing/index.html`, then `git push` | Website updates in about 1 minute |
| App code | `bash scripts/release.sh "notes"`, then commit `app.json` | New release; phones show the update bar |
| Your own phone by USB | `bash scripts/update-phone.sh` | Installs over the old app; version and data stay |

---

## Part 6: Your own domain (optional)

1. Buy a domain, or use one you already have.
2. Open **Settings → Pages → Custom domain**.
3. Type the domain and save. Add the DNS records GitHub shows.
4. Tick **Enforce HTTPS** after the check passes.

---

## If something goes wrong

- **"App not installed"** — the new APK must have a higher `versionCode`. Only `release.sh` raises it. Never install an older build over a newer one.
- **Check says "Update server answered 404"** — there is no published release yet. Run `release.sh` once.
- **Check says "Update server answered 403"** — GitHub limits calls without a login to 60 per hour per network. Try again later.
- **Check says "The update link has no APK file"** — the release must have an `.apk` file attached.
- **The bar does not show** — the app checks at most once in 6 hours, and only when it opens. Use **More → App updates → Check for updates**.
- **Website is blank** — open the **Actions** tab and read the "Deploy website" log.
