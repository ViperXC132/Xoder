# Xoder
AI app and game builder. Runs entirely in the browser: you bring a free-tier API key from any OpenAI-compatible provider (OpenRouter by default), and your key and chats stay in your browser's localStorage.

Local: `npm install && npm run dev`
Deploy: push to `main`, then in the repo go to Settings > Pages > Source > GitHub Actions. `.github/workflows/build.yml` does the rest.
In the app, open Settings and add your key plus one model ID per line (first is the default, the rest are fallbacks).

## Desktop app
Run locally: `npm run desktop`. Build an installer for your OS: `npm run dist` (output in `release/`).
Release for all platforms: bump `version` in package.json, then `git tag v1.0.1 && git push --tags`. The "Release desktop app" workflow builds Windows (.exe), Mac (.dmg) and Linux (.AppImage) installers and attaches them to a draft GitHub Release; open it under Releases and click Publish.
