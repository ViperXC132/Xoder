# Xoder 4.0 ⚡

**A minimal, OpenCode-inspired desktop AI development workspace.** Xoder combines agentic coding, session management, local SQLite persistence, files, browser tabs, skills and an integrated terminal in one focused interface.

## Core capabilities

- **Agent modes:** Build, Plan, Ask, Debug, Review (read-only) and Explain.
- **Tool permissions:** mode-enforced tool access and optional per-action approval.
- **Selectable clarification:** the agent can ask focused questions with clickable choices.
- **Sessions:** progressive landing, named sessions, search, pin, duplicate, archive, restore and delete.
- **Skills:** create reusable workflows and apply them to individual messages with `/skill-name`.
- **Workspace panels:** open Files, Browser, Skills, Settings and Terminal when needed while keeping chat in place.
- **Files:** browse folders, create files/folders, open and edit text files, and delete selected items.
- **Browser:** built-in browser with multiple tabs, navigation controls and localhost support.
- **Terminal:** persistent CMD and PowerShell tabs with live output, input and command history.
- **Local data:** SQLite-backed settings, sessions and messages with legacy localStorage migration.
- **Quick Assistant:** separate tool-free chat companion.
- **Low-noise interface:** minimal orange-accented workspace, responsive panels and keyboard shortcuts.

## Run

```bash
npm install
npm run desktop
```

Browser-only development:

```bash
npm run dev
```

The desktop app is required for filesystem, shell, integrated browser and agent tool execution.

## Setup

1. Open **Settings**.
2. Select an OpenAI-compatible provider or a local model server.
3. Add the API key and model IDs.
4. Choose a workspace folder.
5. Start a session and describe the task.

## Build

```bash
npm run build
npm run dist
```

Windows installers are built with Electron Builder. Installers are written to `release/`.

## Stack

React · TypeScript · Vite · Tailwind CSS · Electron · SQLite · Framer Motion

Git integration is intentionally deferred for the 4.0 foundation; existing Git-related project files and behavior are preserved.
