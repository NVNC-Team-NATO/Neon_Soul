# NEON_SOUL

A holographic memory vault and cyberpunk AI companion interface, built with React, Vite, TypeScript, Tailwind CSS, Zustand, and React Three Fiber.

The interface supports Chinese and English. Use the language button in the top bar to switch; the selection is saved in the browser.

## Nori model showcase

Nori is an additional built-in companion. Select **Nori** in the persona
list to load her Live2D model; your existing personas and saved memories remain
available.

The Nori model was extracted from the **I_NORI ARG game**. She was included
because she fits the setting of NEON_SOUL. All rights to the character and model
belong to their respective owners. If this use infringes your rights, please let
us know. Thank you.

![Nori in NEON_SOUL with expression controls](docs/images/nori-desktop.png)

- **16 expressions:** choose an expression below the model, or use **Auto** to
  follow her replies. Automatic expressions fade back to the default after a
  short pause; manual selections stay until you change or reset them.
- **Head pats:** hold the head and stroke left/right for about a second. You can
  also focus the head with Tab and hold Space. Her head follows the gesture and
  she briefly looks happy. Sleeping disables head pats until she wakes.
- **Existing vaults:** Nori is added automatically when older saved vaults
  are loaded or imported.

The screenshot shows the local interface; its sample conversation was produced
with a test response. The model files and renderer are bundled for local use.
Original source and third-party notices are retained in
[`public/vendor/nori/`](public/vendor/nori/NOTICE.md).

## Quick start

From a terminal:

```sh
git clone https://github.com/Justin-Yonardo/Neon_Soul.git
cd Neon_Soul
npm install
npm run dev
```

If you already have the project, open a terminal in its folder and run the last
two commands. The Electron app opens automatically. Click the **settings gear**
in the top bar, enter your DeepSeek API key, and save. API configuration is done
inside the app; terminal setup does not require an API key or an `.env` file.
The character, manual expressions, and head pats work before chat is configured.

To run a production build locally:

```sh
npm run build
npm start
```

Use `npm run build` for a production build and `npm run lint` to check the source.
Use `npm run test:nori` to check vault migration, expression parsing and
expression timing/priority.
Use `npm start` to launch the built Electron desktop app, or `npm run dist` to create a Windows NSIS installer in `release/`. `npm run start:server` remains available for starting only the Express server.

The desktop app starts the Express API on a local random port, keeps the provider key and memory vault under Electron's per-user data directory, and loads the bundled renderer without exposing Node.js APIs to the page. The tray menu can show the app, export the memory vault, open the data directory, or quit. `Ctrl+Shift+N` toggles the window.

## Persona memories

Use **Inject new memory** to paste a character prompt. Optional `name:` and `visual_theme:` labels help identify the persona and adapt the terminal palette (`cyberpunk`, `fantasy`, or `horror`). The prompt can include an image to project as a holographic portrait. Persona state and chat messages are saved locally in the desktop app. Use the import/export controls in the top bar to move a memory vault as JSON. Browser development falls back to `localStorage`. The persona injector uses the native Electron image picker on desktop; the app also exposes native local folder and audio file pickers for future ambient-media features.

## DeepSeek chat and persona agent

The chat uses the DeepSeek OpenAI-compatible API (`https://api.deepseek.com`, default model `deepseek-chat`). Enter or change the key from the gear/settings button in the top bar. The desktop app saves it in Electron's per-user data directory; the standalone server uses its local ignored configuration file. The key is never returned to the browser. The API server exposes `/api/health`, `/api/chat`, and local-only settings routes, and Vite proxies those routes during development.

The persona agent can inspect neural synchronization, list contained personas, and switch the active persona when explicitly asked. Tool calls are restricted to these local actions and are executed in the browser against the Zustand store. The active persona prompt is combined with the required digital-construct instruction before it reaches DeepSeek.

## Project workspace agent

In the Electron desktop app, the agent automatically receives access to four local roots: **CURRENT_PROJECT**, **Desktop**, **Documents**, and **Downloads**. It can immediately list their directories and read text files without uploading files one by one. When it reads a file, the app shows a confirmation because its contents are sent to the configured AI provider. Common credential and key files, including `.env`, private keys, and certificates, are blocked. Use **CHANGE PROJECT** in the chat header only when you want to change **CURRENT_PROJECT**. The agent can create or replace files when you approve the individual write prompt, and it can propose PowerShell commands; every command requires your approval and runs with the current project folder as its working directory. Set `NEON_SOUL_WORKSPACE_ROOT` before launching the app to use a specific starting project folder. Workspace access is not available in the browser-only development view and is cleared when the app exits.

If no API key is configured, chat displays the setup requirement rather than returning a simulated AI response.

## SOUL_LINK protocol

Each memory vault stores a persistent **SOUL_LINK** affinity value from 0 to 100. The construct advances through six cyberpunk relationship protocols: **COLD BOOT**, **SIGNAL ACQUIRED**, **TRUST HANDSHAKE**, **NEURAL RESONANCE**, **GHOST PROTOCOL**, and **SOUL LINKED**. The connection rises only after meaningful operator messages, with extra signal strength for detailed or explicitly considerate messages. The active level and protocol are included in the AI system prompt, so the construct’s warmth, collaboration, and familiarity evolve with the displayed link state. Existing memory-vault exports without this value load safely at the default 12% COLD BOOT level.
