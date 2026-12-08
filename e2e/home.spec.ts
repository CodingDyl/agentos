import { expect, test } from "@playwright/test";

/**
 * Home: the front door at `/`, above Dashboard. The e2e server has no OpenAI
 * key (see serve.mjs), so the live call is offered but cannot start, and the
 * page has to say why.
 */
test.describe("Home", () => {
  test("is the first screen, above Dashboard in the sidebar", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('main[data-agentos-page="home"]')).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: /AgentOS/ })).toBeVisible();

    const nav = page.getByRole("complementary", { name: "Primary navigation" });
    const hrefs = await nav.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    // The brand mark also links to `/`, so Home is the last such link.
    expect(hrefs.lastIndexOf("/")).toBeGreaterThanOrEqual(0);
    expect(hrefs.indexOf("/dashboard")).toBe(hrefs.lastIndexOf("/") + 1);
    await expect(nav.getByRole("link", { name: /^Home/ })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: /^Dashboard/ })).not.toHaveAttribute("aria-current", "page");
  });

  test("offers hold-to-talk, and says what is missing when there is no OpenAI key", async ({ page }) => {
    await page.goto("/");
    // No live call to start: you hold Ctrl, or tap to talk.
    await expect(page.getByRole("button", { name: "Start live call" })).toHaveCount(0);
    const talk = page.getByRole("button", { name: "Tap to talk" });
    await expect(talk).toBeVisible();
    await expect(talk).toBeDisabled();
    await expect(page.getByRole("complementary", { name: "Requests and voice" })).toContainText("Hold Ctrl and speak");
    await expect(page.getByText("Add OPENAI_API_KEY to .env and restart AgentOS.")).toBeVisible();
    // The state is said in words, not only drawn.
    await expect(page.getByRole("region", { name: "Voice activity" }).getByRole("status")).toHaveText("Ready · hold Ctrl to talk");
    await expect(page.getByRole("list", { name: "Voice status" })).toContainText("no key");
  });

  test("shows real vitals, today's three and quick requests", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");

    const vitals = page.getByRole("complementary", { name: "System vitals" });
    await expect(vitals.getByRole("link", { name: /Waiting on you/ })).toHaveAttribute("href", "/dashboard#needs-you");
    await expect(vitals.getByRole("link", { name: /Active work/ })).toHaveAttribute("href", "/dashboard#active-work");
    await expect(vitals.getByRole("heading", { name: "Today's three" })).toBeVisible();

    const requests = page.getByRole("complementary", { name: "Requests and voice" });
    for (const label of ["Plan today", "Inbox brief", "What needs me?", "Overdue invoices"]) {
      await expect(requests.getByRole("button", { name: label })).toBeEnabled();
    }
    await expect(requests.getByRole("link", { name: /Browse all skills/ })).toHaveAttribute("href", "/connectors");
    await requests.getByRole("button", { name: "Plan today" }).click();
    // Whoever answers (the chat panel, or Hermes when Claude can't), Home is still standing.
    await expect(page.getByRole("heading", { level: 1, name: /AgentOS/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the orb's motion can be paused", async ({ page }) => {
    await page.goto("/");
    const pause = page.getByRole("button", { name: "Pause motion" });
    await expect(pause).toHaveAttribute("aria-pressed", "false");
    await pause.click();
    await expect(page.getByRole("button", { name: "Resume motion" })).toHaveAttribute("aria-pressed", "true");
  });

  test("fits a phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Tap to talk" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator("main").evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  });

  test("Dashboard moved to /dashboard, and /today follows it", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeAttached();
    await expect(page.locator('main[data-agentos-page="mission-control"]')).toBeVisible();
    await page.goto("/today");
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
