# Xoder ⚡

**AI app & game builder that feels alive.**

Bring any OpenAI-compatible API key (OpenRouter by default). Your key and chats stay in localStorage / the desktop app.

## Features (v2)

- **Custom frameless titlebar** with smooth window controls
- **Alive UI** — Framer Motion everywhere (list items, panels, typing indicators, micro-interactions)
- **File Explorer** — create, delete, rename files & folders, open & edit files
- **Integrated Terminal** — full **CMD** and **PowerShell** access with history
- Projects sidebar + Files tab
- Streaming chat with model fallbacks
- Works in browser (chat only) and as a full desktop app (Files + Terminal unlocked)

## Quick start

```bash
npm install
npm run dev          # browser
npm run desktop      # Electron desktop app (recommended)
npm run dist         # build installers → release/
```

In the app open **Settings**, paste your API key and one model ID per line (first = default).

## Desktop capabilities

| Feature            | Browser | Desktop |
|--------------------|---------|---------|
| Chat / code gen    | ✅      | ✅      |
| Custom titlebar    | –       | ✅      |
| File Explorer      | –       | ✅      |
| Create/Delete files| –       | ✅      |
| Terminal (cmd/pwsh)| –       | ✅      |

## Tech

- React 18 + Vite + TypeScript + Tailwind
- Framer Motion
- Electron (frameless + secure preload IPC)
- OpenAI-compatible streaming

---

Made to feel **alive**. Go build something legendary. 🚀
