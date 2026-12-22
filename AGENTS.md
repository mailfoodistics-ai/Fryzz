# FRYZ project rules

These rules are for anyone, or any agent, who changes this project.

## Release after every app change

After you change app code, `app.json`, `assets/` or `android/gradle.properties`:

1. Run `bash scripts/release.sh "what changed"`.
2. Commit `app.json` with the new version and push.

This publishes the new version, so every phone gets the update bar. Do not
install a newer build by USB only: then the phone shows a version that no
release has, and the update bar gets confused.

## Version numbers

Only `scripts/release.sh` raises `version` and `versionCode` in `app.json`.
`scripts/update-phone.sh` keeps the version as it is.

## Download link

Every release must carry the APK as an asset named `fryz.apk`. The website
links to `https://github.com/mailfoodistics-ai/Fryzz/releases/latest/download/fryz.apk`,
so one tap starts the download. `release.sh` does this copy for you.

## Secrets

Never commit `.env`. Keep keys in `.env` only. `landing/` is the website;
`.github/workflows/pages.yml` publishes it on every push to `main`.
