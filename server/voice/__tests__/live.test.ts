import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import express from "express";
import type { ModelRouteDecision } from "../../../shared/model-routing-types";
import type { VoiceStatus } from "../../../shared/voice-types";
import type { VoiceError } from "../fish";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agentos-live-"));
process.env.AGENTOS_UI_DIR = directory;
// Routing must use the keyword heuristic here, never Jev over the network.
delete process.env.JEV_API_KEY;

const { createLiveSession, isLiveConfigured, LIVE_INSTRUCTIONS } = await import("../live");
const { voiceRouter } = await import("../routes");

const KEY = "sk-test-secret-key";
const ENV = ["OPENAI_API_KEY", "OPENAI_LIVE_MODEL", "OPENAI_LIVE_VOICE"] as const;

function clearEnv() {
  for (const name of ENV) delete process.env[name];
}

after(() => fs.rmSync(directory, { recursive: true, force: true }));

describe("GPT-Live session", () => {
  beforeEach(clearEnv);
  afterEach(clearEnv);

  function answering(response: () => Response) {
    const calls: { url: string; init: RequestInit }[] = [];
    const send = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return response();
    }) as typeof fetch;
    return { calls, send };
  }

  const created = () =>
    Response.json({ session: { id: "live_123" }, transport: { type: "webrtc", sdp: "answer-sdp" } }, { status: 201 });

  it("posts the offer to OpenAI with the server's key and maps the answer", async () => {
    process.env.OPENAI_API_KEY = KEY;
    const { calls, send } = answering(created);

    const session = await createLiveSession("offer-sdp", send);
    assert.deepEqual(session, { sdp: "answer-sdp", sessionId: "live_123", model: "gpt-live-1.1" });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.openai.com/v1/live/sessions");
    assert.equal(calls[0].init.method, "POST");
    const headers = calls[0].init.headers as Record<string, string>;
    assert.equal(headers.Authorization, `Bearer ${KEY}`);
    assert.equal(headers["Content-Type"], "application/json");
    assert.ok(calls[0].init.signal instanceof AbortSignal);
    assert.deepEqual(JSON.parse(calls[0].init.body as string), {
      session: {
        model: "gpt-live-1.1",
        instructions: LIVE_INSTRUCTIONS,
        delegation: { type: "client" },
        audio: { output: { voice: "marin" } },
      },
      transport: { type: "webrtc", sdp: "offer-sdp" },
    });
  });

  it("tells GPT-Live what AgentOS can do and to pass the chat's command words on", () => {
    // OpenAI's prompting guide: these headings are what gpt-live-1.1 is trained on.
    assert.match(LIVE_INSTRUCTIONS, /# Delegation policy/);
    assert.match(LIVE_INSTRUCTIONS, /Backend tools:/);
    assert.match(LIVE_INSTRUCTIONS, /Delegate to the backend when:/);
    assert.match(LIVE_INSTRUCTIONS, /Do not delegate when:/);
    for (const ability of ["calendar", "mail", "tasks", "projects", "invoices", "notes"]) assert.match(LIVE_INSTRUCTIONS, new RegExp(ability), ability);
    for (const word of ["allow", "don't allow", "confirm", "stop"]) assert.ok(LIVE_INSTRUCTIONS.includes(`"${word}"`), word);
    assert.match(LIVE_INSTRUCTIONS, /never say you (cannot|can't|have no) /i);
  });

  it("uses the model and voice from the environment when set", async () => {
    process.env.OPENAI_API_KEY = KEY;
    process.env.OPENAI_LIVE_MODEL = " gpt-live-2 ";
    process.env.OPENAI_LIVE_VOICE = "cedar";
    const { calls, send } = answering(created);

    const session = await createLiveSession("offer-sdp", send);
    assert.equal(session.model, "gpt-live-2");
    const body = JSON.parse(calls[0].init.body as string);
    assert.equal(body.session.model, "gpt-live-2");
    assert.equal(body.session.audio.output.voice, "cedar");
  });

  it("refuses without a key and never calls out", async () => {
    const { calls, send } = answering(created);
    assert.equal(isLiveConfigured(), false);
    await assert.rejects(createLiveSession("offer-sdp", send), (e: VoiceError) => e.reason === "not-configured");
    assert.equal(calls.length, 0);
  });

  it("classifies a rejected key without leaking it", async () => {
    process.env.OPENAI_API_KEY = KEY;
    const { send } = answering(() => Response.json({ error: { message: `Incorrect API key: ${KEY}` } }, { status: 401 }));
    await assert.rejects(
      createLiveSession("offer-sdp", send),
      (e: VoiceError) => e.reason === "unauthorized" && !e.message.includes(KEY),
    );
  });

  it("passes on OpenAI's own error, with the key removed", async () => {
    process.env.OPENAI_API_KEY = KEY;
    const { send } = answering(() =>
      Response.json({ error: { message: `The model is overloaded for ${KEY}.` } }, { status: 500 }),
    );
    const realError = console.error;
    const logged: string[] = [];
    console.error = (...parts: unknown[]) => void logged.push(parts.join(" "));
    try {
      await assert.rejects(createLiveSession("offer-sdp", send), (e: VoiceError) => {
        assert.equal(e.reason, "failed");
        assert.ok(e.message.includes("500"));
        assert.ok(e.message.includes("The model is overloaded"));
        assert.ok(!e.message.includes(KEY));
        return true;
      });
    } finally {
      console.error = realError;
    }
    assert.ok(logged.length > 0);
    assert.ok(!logged.join(" ").includes(KEY));
    assert.ok(!logged.join(" ").includes("offer-sdp"));
  });

  it("fails on an answer with no SDP", async () => {
    process.env.OPENAI_API_KEY = KEY;
    const { send } = answering(() => Response.json({ session: { id: "live_123" }, transport: { type: "webrtc" } }, { status: 201 }));
    await assert.rejects(createLiveSession("offer-sdp", send), (e: VoiceError) => e.reason === "failed");
  });

  it("fails plainly when OpenAI cannot be reached", async () => {
    process.env.OPENAI_API_KEY = KEY;
    const send = (async () => {
      throw new Error(`connect ECONNREFUSED with ${KEY}`);
    }) as typeof fetch;
    await assert.rejects(
      createLiveSession("offer-sdp", send),
      (e: VoiceError) => e.reason === "failed" && !e.message.includes(KEY),
    );
  });
});

describe("live voice routes", () => {
  let api: http.Server;
  let url: string;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/voice", voiceRouter);
    api = http.createServer(app);
    await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(api.address() as AddressInfo).port}/api/voice`;
  });

  after(async () => {
    api.closeAllConnections?.();
    await new Promise<void>((resolve) => api.close(() => resolve()));
  });

  beforeEach(clearEnv);
  afterEach(clearEnv);

  const post = (route: string, body: unknown) =>
    fetch(`${url}${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  it("status says whether a live call can start, and nothing about the key", async () => {
    assert.equal(((await (await fetch(`${url}/status`)).json()) as VoiceStatus).liveConfigured, false);

    process.env.OPENAI_API_KEY = KEY;
    const response = await fetch(`${url}/status`);
    const text = await response.text();
    assert.equal(JSON.parse(text).liveConfigured, true);
    assert.ok(!text.includes(KEY));
  });

  it("refuses a session without an offer", async () => {
    assert.equal((await post("/live/session", {})).status, 400);
    assert.equal((await post("/live/session", { sdp: "" })).status, 400);
    assert.equal((await post("/live/session", { sdp: 5 })).status, 400);
  });

  it("answers 503 for a session when no OpenAI key is set", async () => {
    const response = await post("/live/session", { sdp: "offer-sdp" });
    assert.equal(response.status, 503);
    assert.equal(((await response.json()) as { reason: string }).reason, "not-configured");
  });

  it("refuses to route empty text", async () => {
    assert.equal((await post("/live/route", {})).status, 400);
    assert.equal((await post("/live/route", { text: "   " })).status, 400);
  });

  it("returns a routing decision for what was said", async () => {
    const response = await post("/live/route", { text: "Fix the login bug in the codebase" });
    assert.equal(response.status, 200);
    const decision = (await response.json()) as ModelRouteDecision;
    assert.equal(decision.taskType, "execute");
    assert.equal(decision.source, "heuristic");
    assert.equal(typeof decision.model, "string");
    assert.ok(decision.model.length > 0);
  });
});
