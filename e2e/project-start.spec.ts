import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

/**
 * Starting a project: new or existing, its kind and stack, then storyboards.
 * Claude is not called: the three storyboards are put on the record by hand.
 */

const ROOT = path.join(os.tmpdir(), "agentos-e2e");
const record = path.join(ROOT, "ui", "project-starts", "salon-day.json");
const screen = (name: string) => ({ name, purpose: `Use ${name}`, blocks: [{ kind: "heading", label: `${name} title` }, { kind: "button", label: "Add a walk-in" }] });
const board = (id: string, name: string) => ({ id, version: 1, name, idea: `${name} comes first`, screens: [screen("Today"), screen("Booking")] });

const portfolio = path.join(ROOT, "vault", "projects", "PORTFOLIO.md");
let before = "";

test.describe.serial("Starting a project", () => {
  // Later tests count the fixture's workspaces and tasks, so these two leave with the tests.
  test.beforeAll(async () => {
    before = await fs.readFile(portfolio, "utf8");
  });
  test.afterAll(async () => {
    await fs.writeFile(portfolio, before);
    for (const slug of ["salon-day", "old-counter"]) await fs.rm(path.join(ROOT, "vault", "projects", slug), { recursive: true, force: true });
  });

  test("a stack can be added and made the default, and then it leads the menu", async ({ page }) => {
    await page.goto("/operations?tab=stacks");
    await page.getByRole("radio", { name: "Software" }).click();
    await page.getByRole("button", { name: "Add a stack" }).click();
    const form = page.getByRole("form", { name: "Add a software stack" });
    await form.getByRole("button", { name: "Save stack" }).click();
    await expect(form.getByRole("alert")).toBeVisible();
    await form.getByLabel("Name").fill("Test desktop stack");
    await form.getByLabel("Group").fill("Electron");
    await form.getByLabel("When to use it").fill("For the browser test.");
    await form.getByLabel("Tool 1", { exact: true }).fill("Electron");
    await form.getByRole("button", { name: "Save stack" }).click();
    await page.getByRole("button", { name: "Make Test desktop stack the default" }).click();
    await expect(page.getByRole("button", { name: "Remove Test desktop stack" })).toHaveCount(0);

    await page.goto("/workspaces");
    await page.getByRole("button", { name: "New workspace" }).click();
    await page.getByRole("button", { name: /^New project/ }).click();
    await page.getByRole("radio", { name: /^Software/ }).check();
    await expect(page.getByRole("radio", { name: /^Test desktop stack/ })).toBeChecked();
  });

  test("a new app goes from its kind to an approved storyboard", async ({ page }) => {
    await page.goto("/workspaces");
    await page.getByRole("button", { name: "New workspace" }).click();
    await page.getByRole("button", { name: /^New project/ }).click();
    const dialog = page.getByRole("dialog", { name: "New project" });
    await dialog.getByRole("radio", { name: /^App/ }).check();
    await dialog.getByRole("radio", { name: /^SwiftUI/ }).check();
    await expect(dialog.getByRole("button", { name: "Create project" })).toBeDisabled();
    await dialog.getByLabel("Name", { exact: true }).fill("Salon Day");
    await dialog.getByLabel("What do you want?").fill("Show today's bookings first.");
    await dialog.getByRole("button", { name: "Create project" }).click();

    await expect(page).toHaveURL(/\/workspaces\/salon-day\?tab=start$/);
    await expect(page.getByText("Built with SwiftUI")).toBeVisible();
    await expect(page.getByRole("button", { name: "Draw storyboards" })).toBeEnabled();
    expect((await fs.stat(path.join(ROOT, "projects", "salon-day"))).isDirectory()).toBe(true);

    const start = JSON.parse(await fs.readFile(record, "utf8")) as Record<string, unknown>;
    await fs.writeFile(record, JSON.stringify({ ...start, boards: [board("a", "List"), board("b", "Timeline"), board("c", "Cards")] }));
    await page.reload();

    await page.getByRole("radio", { name: "B: Timeline" }).click();
    await expect(page.getByText("Timeline comes first")).toBeVisible();
    await page.getByRole("button", { name: "Edit by hand" }).click();
    await page.getByLabel("Screen 1 name").fill("My day");
    await page.getByRole("button", { name: "Move Screen 1 later" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("2. My day")).toBeVisible();

    await page.getByRole("button", { name: "Approve B" }).click();
    await expect(page.getByRole("button", { name: "Build in chat" })).toBeVisible();
    await page.getByRole("link", { name: "See the tasks" }).click();
    await expect(page.getByText("Build the My day screen")).toBeVisible();
  });

  test("an existing folder is imported and is not offered again", async ({ page }) => {
    const folder = path.join(ROOT, "projects", "old-counter");
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, "package.json"), JSON.stringify({ name: "old-counter", description: "Counts things.", dependencies: { electron: "1" } }));

    await page.goto("/workspaces");
    await page.getByRole("button", { name: "New workspace" }).click();
    await page.getByRole("button", { name: /^Existing project/ }).click();
    const dialog = page.getByRole("dialog", { name: "Existing project" });
    await dialog.getByRole("button", { name: "old-counter" }).click();
    await expect(dialog.getByText(/Built with Electron/)).toBeVisible();
    await dialog.getByRole("button", { name: "Import project" }).click();
    await expect(page).toHaveURL(/\/workspaces\/old-counter$/);

    await page.goto("/workspaces");
    await page.getByRole("button", { name: "New workspace" }).click();
    await page.getByRole("button", { name: /^Existing project/ }).click();
    await dialog.getByLabel("Folder", { exact: true }).fill(folder);
    await dialog.getByRole("button", { name: "Look inside" }).click();
    await expect(dialog.getByRole("button", { name: "Open old-counter" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import project" })).toBeDisabled();
  });
});
