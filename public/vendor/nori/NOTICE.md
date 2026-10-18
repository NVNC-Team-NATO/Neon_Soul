# ARGNori integration sources

The ARGNori model, Cubism Core and recovered model engine were copied from the
local Nori.Web checkout for this integration. Only ARGNori assets are included.

- Upstream project: https://github.com/MF-Dust/Nori.Web
- Model assets: `public/ARGNori_web/` (original character assets; separate rights).
- Cubism Core: `public/cubism_sdk/Core/live2dcubismcore.js`, copyright Live2D Inc.
  Its original license notice remains in the file.
- Recovered engine: `src/live2d/engine.js` and its type boundary.
- Head-pat gesture and spring plugin: `src/live2d/head-pat.ts` and
  `src/live2d/head-pat-plugin.ts`.
- Adapted expression management and input binding: `src/live2d/`.

The original `COPYRIGHT.md`, `THIRD_PARTY_NOTICES.md` and GPL license are retained
in this directory. The upstream GPL notice does not grant new rights to the
character, recovered frontend, model, or Cubism Core. See `COPYRIGHT.md` for the
upstream scope and third-party requirements before redistributing these assets.
