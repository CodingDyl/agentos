import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { DesignGenerationRequestSchema } from "../../../shared/design-generation-types";
import { generate } from "../generation";
import { resetModelCache } from "../higgsfield";
import { getLibrary } from "../library";

/**
 * One whole generation, against a stand-in Higgsfield CLI that writes down what
 * it was asked for and answers with an SVG. No credits, no network.
 */

const root = fs.mkdtempSync(path.join(os.tmpdir(), "agentos-generation-"));
const log = path.join(root, "calls.log");
const kept: Record<string, string | undefined> = {};
let server: http.Server;

function setEnv(name: string, value: string): void {
  kept[name] = process.env[name];
  process.env[name] = value;
}

before(async () => {
  server = http.createServer((_request, response) => {
    response.setHeader("Content-Type", "image/svg+xml");
    response.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M0 0h64v64z"/></svg>');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/logo.svg`;

  const cli = path.join(root, "higgsfield");
  fs.writeFileSync(
    cli,
    `#!${process.execPath}
const args = process.argv.slice(2);
const say = (value) => console.log(JSON.stringify(value));
if (args[0] === "version") console.log("1.0.0");
else if (args[0] === "auth") console.log("signed-in");
else if (args[1] === "list") say([{ job_type: "gpt_image_2_6", display_name: "GPT", type: "image" }]);
else if (args[1] === "get") say({ params: [{ name: "aspect_ratio", enum: ["1:1", "16:9"] }, { name: "image_references" }] });
else { require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n"); say([{ status: "completed", result_url: ${JSON.stringify(url)} }]); }
`,
    { mode: 0o755 },
  );

  setEnv("AGENTOS_HIGGSFIELD_BIN", cli);
  setEnv("AGENTOS_UI_DIR", path.join(root, "ui"));
  setEnv("AGENTOS_MEDIA_DIR", path.join(root, "media"));
  resetModelCache();
});

beforeEach(() => fs.writeFileSync(log, ""));

after(() => {
  server.close();
  resetModelCache();
  for (const [name, value] of Object.entries(kept)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

const calls = (): string[][] => fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as string[]);
const promptOf = (args: string[]) => args[args.indexOf("--prompt") + 1];

const logo = {
  prompt: "A whistle",
  model: "gpt_image_2_6",
  format: "logo-mark",
  size: { width: 1024, height: 1024 },
  fileType: "svg" as const,
  refinePrompt: false,
};

describe("running a generation", () => {
  it("draws a different prompt for each variation and saves real SVG files", async () => {
    const result = await generate(DesignGenerationRequestSchema.parse({ ...logo, count: 3, freedom: "distinct", brief: { constraints: "no text" } }));

    assert.equal(result.status, "completed", result.error ?? "");
    assert.equal(result.error, undefined);
    assert.equal(calls().length, 3);
    assert.equal(new Set(calls().map(promptOf)).size, 3);
    for (const args of calls()) {
      assert.match(promptOf(args), /Avoid: no text/);
      assert.equal(args[args.indexOf("--output_format") + 1], "svg");
      assert.equal(args[args.indexOf("--aspect_ratio") + 1], "1:1");
    }
    assert.equal(new Set(result.results.map((entry) => entry.idea)).size, 3);

    const { assets } = await getLibrary();
    assert.equal(assets.length, 3);
    assert.ok(assets.every((asset) => asset.filename.endsWith(".svg") && asset.width === 64));
  });

  it("spends nothing on a request the model cannot do", async () => {
    const result = await generate(DesignGenerationRequestSchema.parse({ ...logo, model: "nano_banana_3" }));

    assert.equal(result.status, "failed");
    assert.match(result.error ?? "", /cannot draw an SVG/);
    assert.deepEqual(calls(), []);
  });

  it("sends the old request exactly as before when nothing new is asked for", async () => {
    await generate(DesignGenerationRequestSchema.parse({ prompt: "A pool", model: "gpt_image_2_6", aspectRatio: "16:9", count: 2, refinePrompt: false }));

    assert.equal(calls().length, 2);
    for (const args of calls()) {
      assert.deepEqual(args, ["generate", "create", "gpt_image_2_6", "--prompt", "A pool", "--aspect_ratio", "16:9", "--wait", "--wait-timeout", "4m", "--json"]);
    }
  });
});
