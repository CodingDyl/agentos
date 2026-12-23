import { expect, test, type Page } from "@playwright/test";

// Higgsfield is answered here, so the composer can be used without an account
// and without spending credits.
async function higgsfield(page: Page): Promise<{ sent: () => Record<string, unknown> | undefined }> {
  let sent: Record<string, unknown> | undefined;
  const models = [
    { id: "gpt_image_2_5", name: "GPT Image 2.5", kind: "image" },
    { id: "gpt_image_2_6", name: "GPT Image 2.6", kind: "image" },
    { id: "recraft_v4_1", name: "Recraft V4.1", kind: "image" },
  ];
  await page.route("**/api/designs/generation-capability", (route) => route.fulfill({ json: { generation: { available: true, model: "gpt_image_2_5" } } }));
  await page.route("**/api/designs/higgsfield", (route) => route.fulfill({ json: { account: { connected: true, credits: 100 } } }));
  await page.route("**/api/designs/models", (route) => route.fulfill({ json: { models } }));
  await page.route("**/api/designs/models/*/params", (route) =>
    route.fulfill({ json: { params: { aspectRatios: ["1:1", "16:9", "9:16", "21:9"], resolutions: ["1k", "2k"], transparent: true, references: true } } }),
  );
  await page.route("**/api/designs/cost", (route) => route.fulfill({ json: { cost: { perJob: 1, total: route.request().postDataJSON().count } } }));
  await page.route("**/api/designs/generate", (route) => {
    sent = route.request().postDataJSON();
    const result = (idea: string) => ({ assetId: idea, idea, prompt: `${idea} prompt`, referenceAssetIds: [], createdAt: "2026-12-23T10:00:00.000Z" });
    return route.fulfill({
      status: 201,
      json: { generation: { id: "gen_e2e1", status: "completed", request: sent, promptBy: "hermes", results: [result("Coin toss"), result("Pea pattern")], createdAt: "2026-12-23T10:00:00.000Z" } },
    });
  });
  return { sent: () => sent };
}

test.describe("Creative composer", () => {
  test("builds a favicon from the guided form, with a different idea per variation", async ({ page }) => {
    const { sent } = await higgsfield(page);
    await page.goto("/designs");
    await page.getByRole("button", { name: /^Generate/ }).first().click();

    await page.getByRole("radio", { name: "Guided form" }).click();
    const submit = page.getByRole("button", { name: "Generate", exact: true }).last();
    await expect(submit).toBeDisabled();
    await page.getByLabel("Subject", { exact: true }).fill("A football whistle");
    await page.getByLabel("Purpose and format").fill("a club website");
    await page.getByRole("button", { name: "flat vector" }).click();
    await page.getByRole("button", { name: "no text" }).click();
    await page.getByRole("button", { name: "no gradients" }).click();
    await expect(page.getByText("A football whistle, for a club website. Style: flat vector. Avoid: no text, no gradients.")).toBeVisible();

    // A favicon is a vector, so only the models that draw vectors are left.
    await page.getByRole("combobox", { name: "Size" }).selectOption("favicon");
    await expect(page.getByRole("radio", { name: "SVG" })).toBeChecked();
    await expect(page.getByRole("combobox", { name: "Model" })).toHaveValue("gpt_image_2_6");
    await expect(page.getByRole("combobox", { name: "Model" }).getByRole("option", { name: "GPT Image 2.5" })).toHaveCount(0);

    await page.getByRole("radiogroup", { name: "How many variations" }).getByRole("radio", { name: "2" }).click();
    await page.getByRole("radio", { name: "Free play" }).click();
    await submit.click();

    await expect(page.getByText("Coin toss", { exact: true })).toBeVisible();
    await expect(page.getByText("Pea pattern", { exact: true })).toBeVisible();
    expect(sent()).toMatchObject({
      model: "gpt_image_2_6",
      format: "favicon",
      size: { width: 512, height: 512 },
      fileType: "svg",
      freedom: "free",
      count: 2,
      brief: { subject: "A football whistle", constraints: "no text, no gradients" },
    });
  });

  test("takes a prompt of your own at a custom size, and carries the guided answers over", async ({ page }) => {
    const { sent } = await higgsfield(page);
    await page.goto("/designs");
    await page.getByRole("button", { name: /^Generate/ }).first().click();

    await page.getByRole("radio", { name: "Guided form" }).click();
    await page.getByLabel("Subject", { exact: true }).fill("A whistle");
    await page.getByRole("radio", { name: "Write it myself" }).click();
    await expect(page.getByRole("textbox", { name: "Prompt" })).toHaveValue("A whistle.");
    await page.getByRole("textbox", { name: "Prompt" }).fill("My own words");

    const submit = page.getByRole("button", { name: "Generate", exact: true }).last();
    await page.getByRole("combobox", { name: "Size" }).selectOption("custom");
    await page.getByLabel("Width (px)").fill("5000");
    await expect(page.getByText("Use whole numbers from 16 to 4096.")).toBeVisible();
    await expect(submit).toBeDisabled();
    await page.getByLabel("Width (px)").fill("900");
    await page.getByLabel("Height (px)").fill("300");
    await expect(page.getByText(/Saved at exactly 900 × 300\. This model draws 21:9/)).toBeVisible();
    await page.getByRole("radio", { name: "WebP" }).click();
    await submit.click();

    await expect(page.getByText("Coin toss", { exact: true })).toBeVisible();
    expect(sent()).toMatchObject({ prompt: "My own words", size: { width: 900, height: 300 }, fileType: "webp" });
    expect(sent()).not.toHaveProperty("brief");
  });
});
