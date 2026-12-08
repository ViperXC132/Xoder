# Xoder ⚡

**Autonomous AI software engineer.**  
Describe an app — Xoder creates files, folders, runs CMD/PowerShell, and builds it on your machine.

## What it does

- **Agent loop** with real tools: `write_file`, `read_file`, `list_dir`, `create_folder`, `delete_path`, `rename_path`, `run_command`
- Works with OpenAI-compatible APIs that support tool calling (OpenRouter, etc.)
- Falls back to XML tool-call format if the model has no native tools
- **Auto-approve** mode (default) so the agent can work without clicking every step
- OpenCode-inspired IDE layout: sessions · agent feed · files/activity
- Custom frameless titlebar, file explorer, live tool activity panel

## Run

```bash
npm install
npm run desktop    # required for agent tools
```

Browser-only (`npm run dev`) is chat UI without file/shell tools.

1. Open **Settings**
2. Paste API key + model IDs (one per line)
3. Pick a workspace folder in the Files panel
4. Tell Xoder what to build → it writes files and runs commands

## Stack

React · Vite · TypeScript · Tailwind · Framer Motion · Electron

## Publish

```bash
npm run dist
```

Installers land in `release/`. Put icons in `build/icon.ico` and `build/icon.png`.
