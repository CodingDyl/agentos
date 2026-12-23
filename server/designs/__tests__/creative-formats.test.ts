import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { CREATIVE_FORMATS, nearestAspect, needsCrop, vectorModelFor } from "../../../shared/creative-formats";
import { DesignGenerationRequestSchema, type DesignGenerationRequest } from "../../../shared/design-generation-types";
import { composeBrief, hexCodes } from "../../../shared/image-brief";
import { coverSize, finishImage } from "../convert";
import { buildFaviconPack, buildIco, isSquare } from "../favicon";
import { modelParams, readModelParams } from "../higgsfield";
import { readDimensions } from "../media";
import { refuseShape, renderFlags } from "../render-flags";
import { extractImageUrls } from "../renderer";
import { planConcepts, readConcepts, wantsConcepts, withFixedRules } from "../variations";

/** What `higgsfield model get gpt_image_2_6 --json` answered on 2026-12-23, shortened. */
const GPT = readModelParams({
  params: [
    { name: "aspect_ratio", enum: ["auto", "1:1", "3:2", "2:3", "16:9", "9:16", "21:9", "4:5", "5:4"] },
    { name: "background", enum: ["auto", "opaque", "transparent"] },
    { name: "resolution", enum: ["1k", "2k", "4k"] },
    { name: "image_references", type: "array" },
  ],
});
const BARE = readModelParams({ params: [{ name: "prompt", type: "string" }] });
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#e33"/></svg>');

function request(patch: Partial<DesignGenerationRequest> = {}): DesignGenerationRequest {
  return DesignGenerationRequestSchema.parse({ prompt: "A whistle", ...patch });
}

describe("sizes", () => {
  it("offers only presets a request accepts, each with its own id", () => {
    for (const { id, width, height, fileType } of CREATIVE_FORMATS) {
      assert.ok(DesignGenerationRequestSchema.safeParse({ prompt: "x", format: id, size: { width, height }, fileType }).success, id);
    }
    assert.equal(new Set(CREATIVE_FORMATS.map((format) => format.id)).size, CREATIVE_FORMATS.length);
  });

  it("refuses a size no image should have", () => {
    for (const width of [0, 15, 4097, 100.5]) {
      assert.ok(!DesignGenerationRequestSchema.safeParse({ prompt: "x", size: { width, height: 100 } }).success, String(width));
    }
  });

  it("picks the closest shape the model has, and knows when that means a crop", () => {
    assert.equal(nearestAspect({ width: 1200, height: 400 }, GPT.aspectRatios), "21:9");
    assert.equal(nearestAspect({ width: 512, height: 512 }, GPT.aspectRatios), "1:1");
    assert.equal(nearestAspect({ width: 512, height: 512 }, ["auto"]), undefined);
    assert.ok(needsCrop({ width: 1200, height: 400 }, "21:9"));
    assert.ok(!needsCrop({ width: 1920, height: 1080 }, "16:9"));
  });

  it("scales to cover, so a crop never leaves a gap", () => {
    assert.deepEqual(coverSize({ width: 1024, height: 1024 }, { width: 1200, height: 400 }), { width: 1200, height: 1200 });
    assert.deepEqual(coverSize({ width: 2016, height: 864 }, { width: 1500, height: 500 }), { width: 1500, height: 643 });
  });
});

describe("the flags a render is run with", () => {
  it("asks for enough pixels, and no more than the model has", () => {
    assert.deepEqual(renderFlags("gpt_image_2_6", { size: { width: 1920, height: 1080 }, fileType: "jpg" }, GPT), [
      "--aspect_ratio", "16:9", "--resolution", "2k",
    ]);
  });

  it("never sends a flag the model does not have, because the CLI refuses the job", () => {
    assert.deepEqual(renderFlags("z_image", { size: { width: 512, height: 512 }, fileType: "png", transparent: true }, BARE), []);
    assert.deepEqual(renderFlags("z_image", { size: { width: 512, height: 512 } }, undefined), []);
  });

  it("asks each vector model for a vector in its own words", () => {
    const shape = { fileType: "svg" as const };
    assert.deepEqual(renderFlags("gpt_image_2_6", shape, GPT), ["--output_format", "svg"]);
    assert.deepEqual(renderFlags("recraft_v4_1", shape, BARE), ["--model_type", "vector"]);
    assert.deepEqual(renderFlags("ideogram_vector", shape, BARE), ["--operation", "generate"]);
  });

  it("does not ask for transparency in a JPG", () => {
    assert.ok(renderFlags("gpt_image_2_6", { fileType: "png", transparent: true }, GPT).includes("transparent"));
    assert.ok(!renderFlags("gpt_image_2_6", { fileType: "jpg", transparent: true }, GPT).includes("transparent"));
  });

  it("refuses an SVG the model cannot draw before anything is paid for", () => {
    assert.match(refuseShape("nano_banana_3", { fileType: "svg" }, 0) ?? "", /cannot draw an SVG/);
    assert.match(refuseShape("gpt_image_2_6", { fileType: "svg" }, 1) ?? "", /reference images/);
    assert.equal(refuseShape("ideogram_vector", { fileType: "svg" }, 1), undefined);
    assert.equal(refuseShape("nano_banana_3", { fileType: "png" }, 3), undefined);
    assert.equal(vectorModelFor("nano_banana_3", false), "gpt_image_2_6");
    assert.equal(vectorModelFor("recraft_v4_1", true), "ideogram_vector");
  });

  it("does not let a model id pass for a flag", async () => {
    assert.equal(await modelParams("--help"), undefined);
  });
});

describe("variations", () => {
  const four = request({ count: 4, freedom: "distinct", refinePrompt: false });

  it("gives every variation its own prompt, which is what makes the designs differ", async () => {
    for (const freedom of ["close", "distinct", "free"] as const) {
      const { concepts, by } = await planConcepts({ ...four, freedom });
      assert.equal(new Set(concepts.map((concept) => concept.prompt)).size, 4, freedom);
      assert.ok(concepts.every((concept) => concept.prompt.startsWith("A whistle")), freedom);
      assert.equal(by, "operator");
    }
  });

  it("uses the ideas Hermes writes, and fills in any it left out", async () => {
    const { concepts, by } = await planConcepts({ ...four, refinePrompt: true }, async () =>
      'Here you go: [{"title":"Coin toss","prompt":"A whistle as a coin"},{"title":"Copy","prompt":"a whistle as a coin"},{"title":"Pea","prompt":"Only the pea"}]',
    );
    assert.equal(by, "hermes");
    assert.deepEqual(concepts.slice(0, 2).map((concept) => concept.prompt), ["A whistle as a coin", "Only the pea"]);
    assert.equal(concepts.length, 4);
    assert.equal(new Set(concepts.map((concept) => concept.prompt)).size, 4);
  });

  it("still varies when Hermes fails or answers with something unreadable", async () => {
    for (const ask of [async () => "Sorry, no.", async () => Promise.reject(new Error("down"))]) {
      const { concepts, by } = await planConcepts({ ...four, refinePrompt: true }, ask);
      assert.equal(by, "operator");
      assert.equal(new Set(concepts.map((concept) => concept.prompt)).size, 4);
    }
    assert.deepEqual(readConcepts('[{"title":"","prompt":""}]'), []);
  });

  it("leaves callers that ask for no freedom exactly as they were", () => {
    assert.ok(!wantsConcepts(request({ count: 4 })));
    assert.ok(!wantsConcepts(request({ freedom: "distinct" })));
    assert.ok(wantsConcepts(request({ freedom: "free" })));
    assert.equal(withFixedRules("A whistle", request(), {}), "A whistle");
  });
});

describe("the guided brief", () => {
  const brief = {
    subject: "A football whistle on a folded match programme",
    purpose: "an app icon",
    style: "risograph print",
    composition: "centred",
    colour: "#0B3D2E 70%, #f4c430",
    details: "paper grain.",
    constraints: "no text, no gradients",
  };

  it("follows the template, and skips what was left empty", () => {
    assert.equal(
      composeBrief(brief),
      "A football whistle on a folded match programme, for an app icon. Style: risograph print. Composition: centred. Colours: #0B3D2E 70%, #f4c430. Details: paper grain. Avoid: no text, no gradients.",
    );
    assert.equal(composeBrief({ subject: " A whistle ", style: "  " }), "A whistle.");
    assert.equal(composeBrief({}), "");
    assert.deepEqual(hexCodes("#0b3d2e, #0B3D2E and #fff"), ["#0B3D2E", "#FFF"]);
  });

  it("puts back the colours and the avoid list when a rewrite drops them", () => {
    const fixed = withFixedRules("A bold whistle", request({ brief, freedom: "distinct" }), {});
    assert.match(fixed, /Colours: #0B3D2E 70%, #f4c430/);
    assert.match(fixed, /Avoid: no text, no gradients/);
  });

  it("lets free play change the colours, but never the avoid list", () => {
    const fixed = withFixedRules("A bold whistle", request({ brief, freedom: "free" }), {});
    assert.doesNotMatch(fixed, /Colours/);
    assert.match(fixed, /Avoid: no text/);
  });

  it("says what the image is for and what will be cropped", () => {
    const header = request({ format: "email-header", size: { width: 1200, height: 400 }, fileType: "png" });
    assert.match(withFixedRules("x", header, { aspect: "21:9" }), /email header[\s\S]*cropped from its centre to 1200 by 400/);
    assert.doesNotMatch(withFixedRules("x", { ...header, fileType: "svg" }, { aspect: "21:9" }), /cropped/);
  });
});

describe("files", () => {
  it("reads an SVG's size, and finds one in a render's answer", () => {
    assert.deepEqual(readDimensions(SVG), { width: 100, height: 100 });
    assert.deepEqual(readDimensions(Buffer.from('<svg width="300px" height="100" viewBox="0 0 3 1">')), { width: 300, height: 100 });
    assert.equal(readDimensions(Buffer.from('<svg width="100%" height="100%">')), undefined);
    assert.deepEqual(extractImageUrls('[{"result_url":"https://cdn.test/logo.svg?sig=1"}]'), ["https://cdn.test/logo.svg?sig=1"]);
  });

  it("keeps a vector as it came", async () => {
    const kept = await finishImage(SVG, ".svg", { fileType: "svg", size: { width: 512, height: 512 } });
    assert.equal(kept.data, SVG);
    assert.equal(kept.note, undefined);
  });

  it("keeps the paid image and says so when it cannot be converted", async () => {
    const broken = Buffer.from("not an image at all");
    const kept = await finishImage(broken, ".png", { fileType: "jpg", size: { width: 64, height: 64 } });
    assert.equal(kept.data, broken);
    assert.match(kept.note ?? "", /original was kept/);
  });

  it("writes an .ico whose directory points at each image", () => {
    const ico = buildIco([{ size: 16, png: Buffer.from("aaaa") }, { size: 32, png: Buffer.from("bb") }]);
    assert.equal(ico.readUInt16LE(2), 1);
    assert.equal(ico.readUInt16LE(4), 2);
    assert.equal(ico.readUInt8(22), 32);
    const offset = ico.readUInt32LE(22 + 12);
    assert.equal(ico.toString("utf8", offset, offset + ico.readUInt32LE(22 + 8)), "bb");
  });

  it("packs every icon file, with the vector only when there is one", async () => {
    const draw = async () => Buffer.from("png");
    const vector = (await buildFaviconPack(SVG, ".svg", draw)).toString("latin1");
    for (const name of ["favicon.ico", "favicon.svg", "favicon-16x16.png", "apple-touch-icon.png", "icon-512.png", "site.webmanifest", "add-to-head.html"]) {
      assert.ok(vector.includes(name), name);
    }
    assert.ok(!(await buildFaviconPack(Buffer.from("x"), ".png", draw)).toString("latin1").includes("favicon.svg"));
    assert.ok(isSquare({ width: 1024, height: 1020 }));
    assert.ok(!isSquare({ width: 1200, height: 400 }));
    assert.ok(!isSquare({}));
  });

  // `sips` is part of macOS, where AgentOS runs. CI is Linux.
  it("makes the exact size and file type", { skip: process.platform !== "darwin" }, async () => {
    const wide = await finishImage(SVG, ".svg", { fileType: "png", size: { width: 120, height: 40 } });
    assert.equal(wide.note, undefined);
    assert.deepEqual(readDimensions(wide.data), { width: 120, height: 40 });

    const jpg = await finishImage(wide.data, ".png", { fileType: "jpg", size: { width: 60, height: 60 } });
    assert.equal(jpg.extension, ".jpg");
    assert.deepEqual(readDimensions(jpg.data), { width: 60, height: 60 });

    let hasCwebp = true;
    try { execFileSync("cwebp", ["-version"]); } catch { hasCwebp = false; }
    const webp = await finishImage(wide.data, ".png", { fileType: "webp" });
    assert.equal(webp.extension, hasCwebp ? ".webp" : ".png");
    if (!hasCwebp) assert.match(webp.note ?? "", /cwebp/);
  });
});
