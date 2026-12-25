# NEON_SOUL

A holographic memory vault and cyberpunk AI companion interface, built with React, Vite, TypeScript, Tailwind CSS, Zustand, and React Three Fiber.

The interface supports Chinese and English. Use the language button in the top bar to switch; the selection is saved in the browser.

[Desktop pet · 桌宠模式](#nori-desktop-pet) · [Quick start](#quick-start) · [Persona memories](#persona-memories)

## Nori model showcase

**Nori** is the default companion in a fresh vault and appears first in the
persona list. Her Live2D model loads when she is selected; your existing
personas and saved memories remain available.

The Nori model was extracted from the **I_NORI ARG game**. She was included
because she fits the setting of NEON_SOUL. All rights to the character and model
belong to their respective owners. If this use infringes your rights, please let
us know. Thank you.

![Nori sharing a manga with a fish in the opening dialogue](docs/images/nori-workspace.png)

![Nori at 200% zoom using the mouse wheel](docs/images/nori-zoom.png)

- **16 expressions:** choose an expression below the model, or use **Auto** to
  follow her replies. Automatic expressions fade back to the default after a
  short pause; manual selections stay until you change or reset them.
  If Nori's reply omits expression metadata, a short additional request to the
  selected DeepSeek model chooses her expression without rewriting the reply.
  This fallback times out after six seconds and leaves the reply available.
  A newly shown compact head inherits the current live expression and its
  remaining display time. Opening it does not replay old or imported reactions.
- **Expressive replies:** Nori can pair dialogue with detailed action paragraphs,
  grounded in her silver-white hair, mint eyes, black/teal bow, and black/white
  outfit. Action narration is styled separately from speech. DeepSeek chooses
  fitting expressions and can trigger six bundled reactions: nod, head shake,
  excitement, anger, worry, and dizziness. Hugs are narrated roleplay; the model
  does not include a complete hugging animation. Manual expressions, sleep,
  head pats, and reduced-motion preferences take priority over reply reactions.
- **Head pats:** hold the head and stroke left/right for about a second. You can
  also focus the head with Tab and hold Space. Her head follows the gesture and
  she briefly looks happy. Sleeping disables head pats until she wakes.
- **Model zoom** — Scroll over Nori to zoom around the pointer. Drag the
  canvas or her body to reposition her at any scale. Double-click the model
  area or click Reset to restore the original size and position.
- **Optional relationship display** — Nori’s relationship meters are hidden by
  default. Use **Settings → Manage memory → Show Nori’s relationship scores**
  to reveal them. This only changes visibility.
- **Existing vaults:** Nori is added automatically when older saved vaults
  are loaded or imported.

In a fresh vault, Nori is reading manga with a fish outside her window when
you arrive. The screenshots show the opening scene at 100% and 200% zoom.
The model files and renderer are bundled for local use.
Original source and third-party notices are retained in
[`public/vendor/nori/`](public/vendor/nori/NOTICE.md).

## Quick start

From a terminal:

```sh
git clone https://github.com/NVNC-Team-NATO/Neon_Soul.git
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
Use `npm run test:nori` to check vault migration, affinity scoring and persistence,
reply metadata, action narration, native reaction priority, expression timing,
and canvas resizing.
Use `npm run test:agent` to check long-task generation, continuation, cancellation,
API request handling, and chunked file writes.
Use `npm run test:pet` to check desktop-pet window lifecycle, occlusion fallback,
mouse passthrough, layout, and shared memory updates.
Use `npm start` to launch the built Electron desktop app, or `npm run dist` to create a Windows NSIS installer in `release/`. `npm run start:server` remains available for starting only the Express server.

The desktop app starts the Express API on a local random port, keeps the provider key and memory vault under Electron's per-user data directory, and loads the bundled renderer without exposing Node.js APIs to the page. The tray menu can show the app, export the memory vault, open the data directory, or quit. `Ctrl+Shift+N` toggles the window. The global shortcut `Shift+Q` hides or restores the main window or desktop pet even when another app has focus. If another app owns the shortcut, use the tray icon or `Ctrl+Shift+N`.

## Nori desktop pet

Choose **Desktop pet / 桌宠模式** in the top bar to bring Nori onto your desktop.
In Electron, her Live2D model and chat float above your other windows. The
browser offers an in-page preview.

**Compact view on Windows** appears automatically when another topmost window
covers Nori. Her live portrait peeks over the input so you can see her
expression while you chat. Move the covering window away to return to the
full-body view.

<img src="docs/images/nori-pet-compact.png" width="384" alt="Nori pouting above the chat input and demanding a rematch in compact view">

*Sample dialogue with Nori’s angry expression, shown against a dark backdrop.*

> **You** — Oops, my hand slipped. I won again.<br>
> **Nori** — You dummy! Your hand slipped into a ten-hit combo?! One more round. I pick the map!

<details>
<summary>See the full-body desktop pet</summary>

![Full-body Nori beside the same chat](docs/images/nori-pet.png)

</details>

| What you can do | How it works |
| --- | --- |
| Move Nori | Drag her body. Click through transparent areas to keep working underneath. |
| Pat her head | Stroke her head left and right for about a second while she’s awake. |
| Keep chatting | Use the bottom-right chat. Your conversation and synchronization carry over, and Nori reacts with expressions and gestures. |
| Ask about your screen | In Electron, click the scan icon beside the input and drag over a region. The selected image goes to DeepSeek Flash for analysis. The result appears above the input. |
| Return to the main window | Right-click the chat or press **Shift+F10** there, then choose **Return to normal view / 返回正常页面**. You can also use the tray or **Ctrl+Shift+N**. |

Pet mode starts only when you select it. Switching views during a reply stops
generation and saves the partial text without awarding synchronization or
playing a reaction.

<details>
<summary>How Windows detects an overlap</summary>

Windows checks window bounds and stacking order about every 350 ms. This
uses window geometry without capturing the screen. A transparent window can
still count as an overlap. Changing focus alone does not trigger the portrait.
On other platforms, or if the helper is unavailable, the full model stays visible.

</details>

## Persona memories

The normal desktop view keeps the model on the left and chat on the right.
Only the transcript scrolls; the model and message input stay visible. System
status and logs are available in a collapsible panel. Narrow windows use
Character/Chat tabs.

Each persona keeps a separate saved conversation. Switching away and back,
clicking the current persona, or restarting the app preserves it. The header
shows whether local memory is ready, saving, saved, or has encountered an error.

With Nori selected, **Settings → Manage memory / 设置 → 记忆管理** lets you
review, edit, pin or remove individual notes. Local rules keep up to 500 ordinary
notes and 12 pinned notes per vault. Each turn includes pinned notes and up
to eight matches ranked by topic, age and importance. Editing or deleting a
note keeps the original chat intact. Exported vaults include these notes.

Nori uses up to 200 recent messages (48,000 characters) and up to three
relevant excerpts from earlier completed exchanges in this conversation.
Retrieval runs locally without an extra model call. The ranking and pinning
design draws on [SyntaxSenpai](https://github.com/404-Waifu-Not-Found/SyntaxSenpai/blob/32236a46b12b3dc0b342795b040e432dacd341d7/packages/waifu-core/src/memory.ts).

The desktop app simulates time away with a model request at launch and refreshes
the plan on the first conversation after midnight. Daily plans and recent stories
stay in the local home journal. Nothing runs while the app is closed.
Optional idle messages are off by default. When enabled, a focused desktop chat
can make one extra request per day between 09:00 and 21:00 local time after
8–45 minutes of silence. The request uses the home journal without chat history
or workspace tools. A separate opt-in adds up to two relevant preferences or
shared memories to that request. Nori may stay quiet.

### Nori’s notebook (desktop)

Choose **Open mailbox / 打开信箱** below the avatar. The app creates a
`Nori` mailbox on the current user’s system desktop, including redirected
desktops. Only letters intended for you are delivered there as UTF-8 TXT files.
They have Windows line endings for Notepad. Same-day letters use a numeric suffix.
After at least 30 minutes without chatting, the running desktop app may use
one extra model request per day to decide whether to leave a letter. It needs
a new completed Nori conversation turn between attempts. Starting a chat
cancels pending delivery. No letter is generated by the chat tools.

Diaries and notes stay under the app’s local data directory. The desktop app
copies indexed legacy desktop pages back into app data and leaves originals
in place. This separation is a roleplay convention, not encryption.

- **Ask about her diary / 问她借日记** prepares a question you can edit before
  sending it. Nori can decline or share a page. You can always open the files
  yourself.
- During chat Nori can save an entry under Diary, Memories, Collections, Notes,
  or Drawings (text art). Her notebook tools work without Full Access.
  They create new files and read indexed pages only. The ordinary project
  tools keep their separate permission settings.
- Recent page names go to the model with Nori’s chat context. Reading a page
  sends its contents to the configured AI provider as a tool result. A tool
  round can incur an additional API charge. Avoid writing secrets in the files.
- Clearing Nori’s memory removes her index and leaves your TXT files in place.
  Back up this folder separately from vault exports.

Open **Settings → Manage memory / 设置 → 记忆管理** to clear the current
persona or all personas. Review the scope and confirm to delete the selected
chat histories and reset their neural synchronization and Lewdness to zero.
Character definitions, model assets, and API settings remain available. An
unfinished reply is stopped before clearing, and clearing is saved immediately.

![Memory management with a choice of current-persona or all-persona clearing](docs/images/memory-clear-settings.png)

Use **Inject new memory** to paste a character prompt. Optional `name:` and `visual_theme:` labels help identify the persona and adapt the terminal palette (`cyberpunk`, `fantasy`, or `horror`). The prompt can include an image to project as a holographic portrait. Persona state and chat messages are saved locally in the desktop app. Use the import/export controls in the top bar to move a memory vault as JSON. Browser development falls back to `localStorage`. The persona injector uses the native Electron image picker on desktop; the app also exposes native local folder and audio file pickers for future ambient-media features.

## DeepSeek chat and persona agent

The chat uses the DeepSeek OpenAI-compatible API (`https://api.deepseek.com`, default model `deepseek-flash`). Open the gear/settings button to choose DeepSeek Flash, DeepSeek V4 Pro, or a custom model identifier, then save. Existing custom and legacy model settings are preserved. The two current presets use non-thinking mode to keep tool continuations compatible. Enter or change the key in the same settings panel. The desktop app saves it in Electron's per-user data directory; the standalone server uses its local ignored configuration file. The key is never returned to the browser. The API server exposes `/api/health`, `/api/chat`, and local-only settings routes, and Vite proxies those routes during development.

![DeepSeek model selection and the memory-management entry in settings](docs/images/deepseek-model-settings.png)

The persona agent can inspect the active character's neural synchronization, list contained personas, and switch the active persona when explicitly asked. These local persona actions are executed in the browser against the Zustand store. The active persona prompt is combined with the required digital-construct instruction before it reaches DeepSeek.

## Project workspace agent

In the Electron desktop app, the agent automatically receives access to four local roots: **CURRENT_PROJECT**, **Desktop**, **Documents**, and **Downloads**. It can list directories and use text files without uploading files one by one. Use **CHANGE PROJECT** in the chat header only when you want to change **CURRENT_PROJECT**. Set `NEON_SOUL_WORKSPACE_ROOT` before launching the app to use a specific starting project folder. Workspace access is not available in the browser-only development view.

Open **Settings → Agent permissions / 设置 → Agent 权限** and save one of two modes:

- **Ask for approval / 逐次确认** (default): reads, writes, and PowerShell commands show individual confirmation prompts. File tools stay within the available roots; common credential and key files, including `.env`, private keys, and certificates, are blocked.
- **Full Access**: reads, writes, and commands run without individual confirmation prompts. File tools also accept absolute paths and paths outside the project, including other drives and credential files, subject to the current operating-system user's permissions. **Home** and **FileSystem** roots provide entry points to the home directory and the project's drive root.

The permission mode is saved in `neon-soul-permissions.json` under Electron's per-user data directory and restored at startup. Switching back to Ask for approval applies to subsequent tool calls. PowerShell runs with the current project folder as its working directory and its console hidden. A command that explicitly starts a graphical app can still open its window. File-size and command-output limits apply in both modes. Changing permissions adds no screen capture or mouse/keyboard automation.

If no API key is configured, chat displays the setup requirement rather than returning a simulated AI response.

### Long-running generation

Agent requests no longer impose the application's former 1,200-token output cap
or four-round tool limit. The provider still limits each individual generation:
when it reports `finish_reason: length`, text is continued in another request and
combined in the terminal. Incomplete tool calls are discarded, never executed;
the agent retries with smaller calls (up to three recovery attempts without a
usable result). Provider failures and stalled continuations are reported rather
than treated as completed tasks. Each additional generation uses API quota.

Large files are generated in small sequential chunks: the first
`write_workspace_file` call replaces/creates the file, and subsequent calls use
`append: true`. Each chunk requires approval in Ask for approval mode. The per-call size checks
and read limits apply in both modes; workspace boundaries, credential-file restrictions,
and command approvals depend on the selected permission mode. The complete generated file is not capped by a
single write's size limit. Appends require an existing file.

Use the **Stop task** button in place of Send to cancel generation and prevent
further tool calls. Text already received is saved as incomplete when a task
fails or is stopped. Already-started local operations may still finish, and
approved file changes (including partial files) are not rolled back.

Long tasks preserve and send the full request and all complete tool exchanges
on every generation; the application does not silently drop older context or
reject it at a character or message-count threshold. The HTTP request body is
limited to 10 MB as a resource safeguard. The provider's own model context
window still applies, so sufficiently long conversations can be rejected by
the provider. Workspace file-read and command-output safeguards also remain.

After changing backend code in desktop development, stop the existing
`npm run dev` process with `Ctrl+C` and run it again. The TypeScript watcher
rebuilds the backend, but does not restart the API embedded in Electron.

## Neural synchronization

The displayed **Neural synchronization / 神经同步率** is relationship affinity,
stored separately for each character. It starts at **0%** and is capped at
**100%**. It progresses through **Stranger**, **Acquainted**,
**Familiar**, **Trusted**, **Close**, and **In sync**. The current value and
stage guide the character's familiarity and warmth in conversation.

The AI assesses the conversation in its final reply and can award **0 or +1**
point for a successful, completed reply. Most turns leave synchronization unchanged;
meaningful interaction and cooperation can gradually build it. Failed or
stopped replies do not award points. Asking for points, routine requests, and
repeated thanks do not automatically increase the score. Manual expression
changes and head pats do not automatically raise it either.

The underlying affinity is saved separately for each character across restarts and included
in memory-vault imports and exports. Older vaults without character affinity
start at **0%**; their previous cosmetic synchronization/link percentages are
not converted into relationship progress.
