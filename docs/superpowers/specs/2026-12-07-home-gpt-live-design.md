# Home and GPT-Live voice: design

**Date:** 2026-12-07 · **Status:** approved by the owner ("Yes, build it")

## Intent

The owner wants to talk to AgentOS in a smooth, hands-free call, on a Home
page that looks like a command centre (reference: Chase AI's "Claude OS"
screen). Jev must profile each request so the correct model does the work.

## Goals

- **Home** is a new page at `/`, above Dashboard in the sidebar. Dashboard
  (Mission Control) moves to `/dashboard`; `/today` redirects there.
- **GPT-Live** (`gpt-live-1.1`) is the voice: full duplex, over WebRTC.
- **Jev routes.** GPT-Live only talks. Each request it delegates goes through
  the existing Jarvis pipeline, where `resolveModelRoute` (Jev, then a keyword
  heuristic) picks the model. Home shows that decision.

## Non-goals

- No new agent, tool, memory or approval path. Voice stays transport only.
- Fish Audio and hold-Control stay as they are. They are the fallback when no
  OpenAI key is set.
- No wake word. No Claude Code / Codex switch on Home.

## Anti-goals

- The OpenAI key must never reach the browser.
- A live call must never send, delete or spend without the confirmations the
  ⌘J chat already asks for.

## Approaches considered

1. **GPT-Live with client delegation into the existing Jarvis pipeline
   (chosen).** The browser hears `session.delegation.created`, sends what was
   said through `jarvis.send`, and returns the answer with
   `session.commentary.append`. Reuses the ⌘J Claude chat (AgentOS tools,
   confirmations), page intercepts, Hermes fallback and Jev routing.
2. **GPT-Live with Responses delegation.** OpenAI runs the backend model. It
   cannot reach AgentOS tools or Claude, and Jev would have no part.
3. **Realtime API (`gpt-realtime`) with tools.** One model does speech and
   reasoning. Not the model the owner asked for, and no hand-off to Jev.

## How it works

```text
mic ──WebRTC──▶ GPT-Live ──session.delegation.created──▶ browser
                                                      │ text heard so far
                                                      ▼
                             POST /api/voice/live/route  (Jev decision, shown on Home)
                             jarvis.send(text)  → ⌘J Claude chat │ page intercept │ Hermes
                                                      │ answer text
                                                      ▼
speaker ◀──WebRTC── GPT-Live ◀──session.commentary.append── browser
```

- `POST /api/voice/live/session` `{ sdp }` → the server posts
  `{ session, transport: { type: "webrtc", sdp } }` to
  `https://api.openai.com/v1/live/sessions` with the server-side key and
  returns `{ sdp, sessionId?, model }`.
- `POST /api/voice/live/route` `{ text }` → `ModelRouteDecision`.
- `GET /api/voice/status` gains `liveConfigured`.
- Env: `OPENAI_API_KEY`, optional `OPENAI_LIVE_MODEL` (default
  `gpt-live-1.1`), `OPENAI_LIVE_VOICE` (default `marin`).

## Home page

Three columns inside the normal app shell: left rail (real AgentOS numbers,
Claude usage, today's three), centre (a large particle orb, the state in
words, the last words heard and said, Jev's decision), right rail (quick
requests, skills link, Start live call). Home is the one documented exception
to Quiet Terminal's "no glow, no all-caps" rule; DESIGN.md records it.

## Left to the builder

Orb drawing, exact layout values, how call phases are inferred (the API has no
confirmed speech-started event, so audio levels and transcript deltas decide).

## Not verifiable without a key

The live call against OpenAI. Event names come from OpenAI's docs as read on
2026-12-07; the parser is tolerant and tested against those shapes only.
