import { expect, test } from "@playwright/test";

/**
 * Plans-only mode on Operations → AI Stack: one switch turns off every AI
 * that bills per use, and says so on each card.
 */

test.describe("Plans-only mode", () => {
  // Other specs share this server, so the mode never outlives this file.
  test.afterAll(async ({ request }) => {
    await request.put("/api/ai-stack/plans-only", { data: { plansOnly: false } });
  });

  test("switches pay-per-use AIs off, explains why, and switches back", async ({ page }) => {
    await page.goto("/operations?tab=stack");

    const mode = page.getByRole("switch", { name: "Only use my plans and local models" });
    await expect(mode).toBeVisible();
    await expect(page.getByRole("switch", { name: /Switch (on|off) Hermes$/ })).toBeVisible();

    await mode.click();

    await expect(page.getByText("On. Only Claude Code, Codex, Grok Bot and Ollama run.", { exact: false })).toBeVisible();
    await expect(page.getByText("and this one bills per use", { exact: false }).first()).toBeVisible();
    // A blocked AI has no switch of its own: flipping it could not bring it back.
    await expect(page.getByRole("switch", { name: /Switch (on|off) Hermes$/ })).toHaveCount(0);
    await expect(page.getByRole("switch", { name: /Switch (on|off) Claude Code/ })).toBeVisible();
    if (process.env.PLANS_ONLY_SHOT) await page.screenshot({ path: process.env.PLANS_ONLY_SHOT, fullPage: false });

    await page.getByRole("switch", { name: "Allow AIs that bill per use" }).click();
    await expect(page.getByRole("switch", { name: /Switch (on|off) Hermes$/ })).toBeVisible();
  });
});
