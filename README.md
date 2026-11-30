<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/d412a9f7-72e9-4623-b3cf-daa07c610a7e

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install --legacy-peer-deps`
2. Configure environment variables in `.env` (never expose `GEMINI_API_KEY` in frontend code):
   - `GEMINI_API_KEY` — Google Gemini API key for server-side Live API ephemeral token minting (`ai.authTokens.create` on `v1alpha`), `gemini-3.8-live` audio streaming, `gemini-4-hydrogen` text fallback, `gemini-3.8-flash-lite-tts`, and `gemini-3.5-transcribe`.
   - `APP_URL` — Public origin URL in production deployments.
   - Without `GEMINI_API_KEY`, VelaVaani runs transparently in Demo Mode with deterministic local calculation and accessible text/transcript fallback.
3. Run the development server:
   `npm run dev`
   Open `http://localhost:3000` (use `http://localhost:3000/?autostart=1` to jump directly into the workspace).

## Multilingual Voice Assistant (Gemini Live API)

- **Supported Languages**: Tamil (`ta-IN`), English (`en-IN`), and Hindi (`hi-IN`), with user-controlled automatic language detection (`Auto-Detect: ON/OFF`) and manual language switching.
- **Model & Audio Protocol**:
  - Live Model: `gemini-3.8-live` via `@google/genai`
  - Input Audio: 16 kHz mono 16-bit PCM (`audio/pcm;rate=16000`) captured via `AudioWorkletNode` (with `ScriptProcessorNode` fallback and automatic resampling)
  - Output Audio: 24 kHz mono 16-bit PCM streamed in real time with `Stop`, `Repeat`, `Interrupt`, and `End Session` resource cleanup
- **Security & Tenant Isolation**:
  - `POST /api/voice/session` mints a short-lived, `businessId`-scoped session credential and, when `GEMINI_API_KEY` is configured, requests a constrained `v1alpha` Google Gemini Ephemeral Auth Token (`ai.authTokens.create`).
  - Browser clients never receive the permanent `GEMINI_API_KEY`; they connect directly using the short-lived `auth_tokens/...` credential or fall back to the authenticated `/api/voice/live` WebSocket bridge.
  - All financial calculations are executed deterministically in integer paise and require human confirmation before saving to the ledger.

## Testing & Deployment

- Run unit tests (including the 10-case multilingual voice test plan and audio PCM utilities):
  `npx tsx --test src/**/*.test.ts`
- Typecheck & production build:
  `npm run lint && npm run build`
- Start production server:
  `npm run start`
