    # NEON_SOUL

A holographic memory vault and cyberpunk AI companion interface, built with React, Vite, TypeScript, Tailwind CSS, Zustand, and React Three Fiber.

The interface supports Chinese and English. Use the language button in the top bar to switch; the selection is saved in the browser.

## Run locally

```sh
npm install
Copy-Item .env.example .env
# Add your DeepSeek API key to .env
npm run dev
```

Use `npm run build` for a production build and `npm run lint` to check the source.
For production, set `DEEPSEEK_API_KEY` in the server environment, run `npm run build`, then `npm start`. The Express server serves the built app and keeps the provider key on the server. It binds to `127.0.0.1` by default; set `HOST=0.0.0.0` when the deployment environment needs an externally reachable listener.

## Persona memories

Use **Inject new memory** to paste a character prompt. Optional `name:` and `visual_theme:` labels help identify the persona and adapt the terminal palette (`cyberpunk`, `fantasy`, or `horror`). The prompt can include an image to project as a holographic portrait. Persona state currently lives in memory and resets when the page reloads.

## DeepSeek chat and persona agent

The chat uses the DeepSeek OpenAI-compatible API (`https://api.deepseek.com`, default model `deepseek-chat`). You can enter or change the key from the gear/settings button in the top bar; it is saved to the local server's ignored `.env` file and never returned to the browser. You can also configure `DEEPSEEK_API_KEY` manually; never put provider keys in client-side `VITE_*` variables. The API server exposes `/api/health`, `/api/chat`, and local-only settings routes, and Vite proxies those routes during development.

The persona agent can inspect neural synchronization, list contained personas, and switch the active persona when explicitly asked. Tool calls are restricted to these local actions and are executed in the browser against the Zustand store. The active persona prompt is combined with the required digital-construct instruction before it reaches DeepSeek.

If no API key is configured, chat displays the setup requirement rather than returning a simulated AI response.
