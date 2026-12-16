import { expect, test, type Page } from "@playwright/test";
import { boardArtifacts, makeRun, serveBoards, serveRun, stages } from "./rebuild-fixtures";

/**
 * The website rebuild screens, over runs served at the network layer: the page
 * is the real one, no worker starts and nothing is written to the vault.
 * The one real call is a refused plan, to prove the route and its schema exist.
 */

type Body = Record<string, unknown>;

/** Opens a workspace's start form, answering the start call with a run and recording what was sent. */
async function openStartForm(page: Page): Promise<{ sent: () => Body | undefined }> {
  let sent: Body | undefined;
  await page.route("**/api/delivery/start", async (route) => {
    sent = route.request().postDataJSON() as Body;
    await route.fulfill({ status: 201, json: makeRun("run-started", { workspaceSlug: "pantry-pilot", stages: stages("storyboard") }) });
  });
  await page.goto("/delivery/pantry-pilot");
  await expect(page.getByRole("form", { name: /from scratch/ })).toBeVisible();
  return { sent: () => sent };
}

async function fillClient(page: Page) {
  await page.getByLabel("Target market").fill("Homeowners");
  await page.getByLabel("Location").fill("Leeds");
}

test.describe("start form", () => {
  test("asks for references first, then what to build, then the brief", async ({ page }) => {
    await openStartForm(page);
    const form = page.getByRole("form", { name: /from scratch/ });
    const headings = await form.getByRole("heading", { level: 3 }).allTextContents();
    expect(headings.filter((text) => /references/i.test(text))).toEqual(["Inspiration references"]);
    const order = await form.evaluate((node) => ["Inspiration references", "What to build", "About the client"].map((text) => (node.textContent ?? "").indexOf(text)));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    await expect(form.getByRole("radiogroup")).toHaveCount(0);
    await expect(form.getByRole("radio")).toHaveCount(3);
    await expect(form.getByRole("radio", { name: /Plain website/ })).toBeChecked();
  });

  test("website: sends the plain features and no prompt", async ({ page }) => {
    const { sent } = await openStartForm(page);
    await expect(page.getByLabel("CRM", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Quotes", { exact: true })).toHaveCount(0);
    await page.getByLabel("Blog", { exact: true }).check();
    await fillClient(page);
    await page.getByRole("button", { name: "Start the website" }).click();
    await expect.poll(sent).toBeTruthy();
    expect(sent()).toMatchObject({ workspaceSlug: "pantry-pilot", buildMode: "website", requiredFunctions: ["contact_form", "blog"], referenceAssetIds: [] });
    expect(sent()).not.toHaveProperty("softwareBrief");
  });

  test("website with CRM: contact form, crm, quotes and bookings start ticked", async ({ page }) => {
    const { sent } = await openStartForm(page);
    await page.getByRole("radio", { name: /CRM, quotes or bookings/ }).check();
    for (const name of ["Contact form", "CRM", "Quotes", "Bookings"]) await expect(page.getByLabel(name, { exact: true })).toBeChecked();
    await fillClient(page);
    await page.getByRole("button", { name: "Start the website" }).click();
    await expect.poll(sent).toBeTruthy();
    expect(sent()).toMatchObject({ buildMode: "website_crm", requiredFunctions: ["contact_form", "crm", "quotes", "booking"] });
    expect(sent()).not.toHaveProperty("softwareBrief");
  });

  test("software: a prompt box instead of ticks, an error beside it when empty, and nothing hidden is sent", async ({ page }) => {
    const { sent } = await openStartForm(page);
    await page.getByRole("radio", { name: /Full software/ }).check();
    await expect(page.getByLabel("Contact form", { exact: true })).toHaveCount(0);
    const prompt = page.getByLabel("What should the software do?");
    await fillClient(page);

    await page.getByRole("button", { name: "Start the website" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Describe the software you want built." })).toBeVisible();
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveAttribute("aria-invalid", "true");
    expect(sent()).toBeUndefined();

    await prompt.fill("A quote builder and a booking admin inside the site.");
    await expect(page.getByText("52 of 8,000 characters")).toBeVisible();

    // Switching away and back keeps the text; a website submits no prompt.
    await page.getByRole("radio", { name: /Plain website/ }).check();
    await expect(prompt).toHaveCount(0);
    await page.getByRole("radio", { name: /Full software/ }).check();
    await expect(prompt).toHaveValue("A quote builder and a booking admin inside the site.");
    await page.getByRole("button", { name: "Start the website" }).click();
    await expect.poll(sent).toBeTruthy();
    expect(sent()).toMatchObject({ buildMode: "software", softwareBrief: "A quote builder and a booking admin inside the site.", requiredFunctions: [] });
  });

  test("a prompt typed under software is not sent once the mode is website", async ({ page }) => {
    const { sent } = await openStartForm(page);
    await page.getByRole("radio", { name: /Full software/ }).check();
    await page.getByLabel("What should the software do?").fill("Typed, then abandoned");
    await page.getByRole("radio", { name: /Plain website/ }).check();
    await fillClient(page);
    await page.getByRole("button", { name: "Start the website" }).click();
    await expect.poll(sent).toBeTruthy();
    expect(sent()).not.toHaveProperty("softwareBrief");
    expect(sent()).toMatchObject({ buildMode: "website" });
  });

  test("fits a phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await openStartForm(page);
    await page.getByRole("radio", { name: /Full software/ }).check();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe("storyboard review", () => {
  test("shows three boards, keeps Approve off until one is chosen, and approves with the choice", async ({ page }) => {
    let run = makeRun("run-sb", { artifacts: boardArtifacts(), stages: stages("storyboard").map((entry) => (entry.id === "storyboard" ? { ...entry, revision: 1 } : entry)) });
    const posts: { path: string; body: Body }[] = [];
    await serveBoards(page);
    await serveRun(page, () => run, (path, body) => {
      posts.push({ path, body });
      run = makeRun("run-sb", { artifacts: boardArtifacts(), storyboardChoice: body.choice, stages: stages("hero").map((entry) => (entry.id === "hero" ? { ...entry, status: "in_progress" } : entry)) });
      return run;
    });
    await page.goto("/rebuilds/run-sb");

    await expect(page.getByText("They are not the design.").first()).toBeVisible();
    const boards = page.getByRole("group", { name: "Storyboards" });
    await expect(boards.getByRole("img", { name: /at desktop width/ })).toHaveCount(3);
    await expect(boards.getByRole("img", { name: /at phone width/ })).toHaveCount(3);
    const approve = page.getByRole("button", { name: "Choose a storyboard to approve" });
    await expect(approve).toBeDisabled();
    await expect(page.getByRole("button", { name: "Request changes" })).toBeDisabled();

    // Open large, choose from the viewer.
    await boards.getByRole("button", { name: "Open Storyboard B at desktop and phone width" }).click();
    const viewer = page.getByRole("dialog", { name: "Storyboard B" });
    await expect(viewer.getByRole("img", { name: "Storyboard B at desktop width" })).toBeVisible();
    await viewer.getByRole("button", { name: "Choose Storyboard B" }).click();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();

    await expect(boards.getByRole("button", { name: "Chosen" })).toHaveCount(1);
    await page.getByRole("button", { name: "Approve Storyboard B" }).click();
    expect(posts).toHaveLength(1);
    expect(posts[0].path).toBe("/stages/storyboard/approve");
    expect(posts[0].body).toMatchObject({ revision: 1, choice: "board-b" });
    await expect(page.getByText("You chose")).toBeVisible();
  });

  test("changes need a note, and the note is sent without a choice", async ({ page }) => {
    const posts: { path: string; body: Body }[] = [];
    await serveBoards(page);
    const run = makeRun("run-sb2", { artifacts: boardArtifacts(), stages: stages("storyboard").map((entry) => (entry.id === "storyboard" ? { ...entry, revision: 1 } : entry)) });
    await serveRun(page, () => run, (path, body) => {
      posts.push({ path, body });
      return run;
    });
    await page.goto("/rebuilds/run-sb2");
    const ask = page.getByRole("button", { name: "Request changes" });
    await expect(ask).toBeDisabled();
    await page.getByLabel(/What should change/).fill("Fewer sections on all three.");
    await ask.click();
    expect(posts[0]).toMatchObject({ path: "/stages/storyboard/request-changes", body: { revision: 1, note: "Fewer sections on all three." } });
    expect(posts[0].body).not.toHaveProperty("choice");
  });

  test("the hero stage says it is hero-only and shows the chosen board; the board shows afterwards", async ({ page }) => {
    await serveBoards(page);
    const heroStages = stages("hero").map((entry) => (entry.id === "storyboard" ? { ...entry, revision: 1 } : entry));
    const hero = ["concept-a", "concept-b", "concept-c"].map((id) => ({ id: `${id}-d`, stage: "hero", media: "image", title: `${id} (desktop)`, path: `x-${id}-desktop.png`, href: `/e2e-boards/board-a-desktop-r1.svg`, revision: 1, createdAt: "2026-12-15T09:00:00.000Z" }));
    const run = makeRun("run-hero", { storyboardChoice: "board-c", artifacts: [...boardArtifacts(), ...hero], stages: heroStages });
    await serveRun(page, () => run, () => run);
    await page.goto("/rebuilds/run-hero");
    await expect(page.getByText("These are hero-only concepts")).toBeVisible();
    await expect(page.getByText("The heroes follow Storyboard C: Guided")).toBeVisible();
    await expect(page.getByRole("img", { name: "Storyboard C at desktop width" }).first()).toBeVisible();
  });
});

test.describe("change the plan", () => {
  const oldRun = (parts: Record<string, unknown> = {}) => makeRun("run-old", { stages: stages("hero", true), ...parts });

  test("an older run counts its own seven stages, with none missing from the list", async ({ page }) => {
    const run = oldRun();
    await serveRun(page, () => run, () => run);
    await page.goto("/rebuilds/run-old");
    await expect(page.getByText("3 of 7 stages complete")).toBeVisible();
    await expect(page.getByRole("list", { name: "Stages" }).getByRole("heading", { level: 2 })).toHaveCount(7);
    await expect(page.getByRole("heading", { name: /Storyboards/ })).toHaveCount(0);
  });

  test("edits the mode and features, then starts again from storyboards, through the plan route", async ({ page }) => {
    const posts: { path: string; body: Body }[] = [];
    let run = oldRun();
    await serveRun(page, () => run, (path, body) => {
      posts.push({ path, body });
      run = makeRun("run-old", { buildMode: body.buildMode, requiredFunctions: body.requiredFunctions, stages: body.startStoryboards ? stages("storyboard") : stages("hero", true) });
      return run;
    });
    await page.goto("/rebuilds/run-old");
    await page.getByRole("button", { name: "Change the plan" }).click();
    const form = page.getByRole("form", { name: "Change the plan" });
    await form.getByRole("radio", { name: /CRM, quotes or bookings/ }).check();
    await form.getByLabel("CRM", { exact: true }).uncheck();
    await form.getByRole("button", { name: "Save the plan" }).click();
    await expect(page.getByText("Plan saved. Nothing has started yet.")).toBeVisible();
    expect(posts[0]).toMatchObject({ path: "/plan", body: { buildMode: "website_crm", requiredFunctions: ["contact_form", "quotes", "booking"], startStoryboards: false } });

    await page.getByRole("button", { name: "Change the plan" }).click();
    await expect(page.getByText(/Kept: the capture, the research, any hero concepts already made and your notes on them/)).toBeVisible();
    // Starting is the one filled button, ahead of the save that starts nothing.
    const fill = (name: string) => page.getByRole("button", { name }).evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(await fill("Start again from storyboards")).not.toBe(await fill("Save the plan only"));
    await expect(form.getByRole("button", { name: /^(Start again from storyboards|Save the plan only|Cancel)$/ })).toHaveText(["Start again from storyboards", "Save the plan only", "Cancel"]);
    await page.getByRole("button", { name: "Start again from storyboards" }).click();
    expect(posts[1].body).toMatchObject({ startStoryboards: true, buildMode: "website_crm" });
    await expect(page.getByRole("heading", { name: /Storyboards/ })).toBeVisible();
  });

  test("a server refusal shows beside the buttons", async ({ page }) => {
    const run = oldRun();
    await serveRun(page, () => run, () => run);
    // Later routes win, so this refusal sits in front of the run's own.
    await page.route("**/api/rebuilds/run-old/plan", (route) => route.fulfill({ status: 409, json: { error: "A stage is working right now. Wait for it to finish, then change the plan." } }));
    await page.goto("/rebuilds/run-old");
    await page.getByRole("button", { name: "Change the plan" }).click();
    await page.getByRole("button", { name: "Save the plan" }).click();
    await expect(page.getByRole("form", { name: "Change the plan" }).getByRole("alert")).toContainText("A stage is working right now");
  });

  test("is off with the reason when a stage is working or the features are approved", async ({ page }) => {
    let run = oldRun({ stages: stages("working", true) });
    await serveRun(page, () => run, () => run);
    await page.goto("/rebuilds/run-old");
    await expect(page.getByRole("button", { name: "Change the plan" })).toBeDisabled();
    await expect(page.getByText("A stage is working right now. Wait for it to finish, then change the plan.")).toBeVisible();

    run = oldRun({ stages: stages("functions-approved", true).map((entry) => (entry.id === "preview" ? { ...entry, status: "not_started" } : entry)) });
    await page.reload();
    await expect(page.getByRole("button", { name: "Change the plan" })).toBeDisabled();
    await expect(page.getByText("The features are already approved, so the plan can no longer change.")).toBeVisible();
  });

  test("does not offer storyboards once the hero is approved", async ({ page }) => {
    const run = oldRun({ stages: stages("done-through-hero", true) });
    await serveRun(page, () => run, () => run);
    await page.goto("/rebuilds/run-old");
    await page.getByRole("button", { name: "Change the plan" }).click();
    await expect(page.getByRole("button", { name: "Start again from storyboards" })).toHaveCount(0);
    await expect(page.getByText("The hero is already approved, so storyboards can no longer come before it.")).toBeVisible();
  });
});

test("the real plan route refuses a software plan with no prompt", async ({ request }) => {
  const response = await request.post("/api/rebuilds/no-such-run/plan", { data: { buildMode: "software", requiredFunctions: [], referenceAssetIds: [], startStoryboards: false } });
  expect(response.status()).toBe(422);
  expect(((await response.json()) as { error: string }).error).toBe("Describe the software you want built.");
});
