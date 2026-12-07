import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { navigationItems } from "../navigation";

function itemsIn(section: string) {
  return navigationItems.filter((item) => (item.section ?? "primary") === section);
}

function labelsIn(section: string) {
  return itemsIn(section).map((item) => item.label);
}

describe("sidebar navigation", () => {
  it("puts Home on / and above Dashboard, which lives on /dashboard", () => {
    const home = navigationItems.find((item) => item.href === "/");
    assert.equal(home?.label, "Home");
    assert.equal(home?.section ?? "primary", "primary");
    assert.deepEqual(labelsIn("primary"), ["Home", "Dashboard", "Inbox"]);
    assert.equal(navigationItems.find((item) => item.label === "Dashboard")?.href, "/dashboard");
  });

  it("does not keep a Today nav label", () => {
    assert.equal(
      navigationItems.some((item) => item.label === "Today"),
      false,
    );
  });

  it("groups Business, Traction and Finance under Business, in that order", () => {
    assert.deepEqual(labelsIn("business"), ["Business", "Traction", "Finance"]);
    assert.deepEqual(
      itemsIn("business").map((item) => item.href),
      ["/business", "/traction", "/finance"],
    );
  });

  it("groups Workspaces and Creative under Work, in that order", () => {
    const work = itemsIn("work");
    const labels = work.map((item) => item.label);
    assert.ok(labels.includes("Workspaces"));
    assert.ok(labels.includes("Creative"));
    assert.equal(labels.indexOf("Workspaces") < labels.indexOf("Creative"), true);
    assert.equal(work.find((item) => item.label === "Creative")?.href, "/designs");
    assert.equal(labels[labels.indexOf("Creative") + 1], "Taste Vault");
    assert.equal(work.find((item) => item.label === "Taste Vault")?.href, "/taste");
    assert.equal(work.find((item) => item.label === "Workspaces")?.href, "/workspaces");
  });

  it("renames Learning to HUB and groups it with Memory and Knowledge", () => {
    assert.deepEqual(labelsIn("memory"), ["HUB", "Memory", "Knowledge"]);
    assert.deepEqual(
      itemsIn("memory").map((item) => item.href),
      ["/learning", "/memory", "/knowledge"],
    );
    assert.equal(
      navigationItems.some((item) => item.label === "Learning"),
      false,
    );
  });

  it("keeps Agents as a tab on Operations, and Career is gone", () => {
    const operations = itemsIn("operations");
    const labels = operations.map((item) => item.label);
    assert.ok(!labels.includes("Career"));
    assert.ok(!labels.includes("Agents"), "the specialists are a tab on Operations");
    assert.ok(labels.includes("Operations"));
    assert.equal(operations.find((item) => item.label === "Operations")?.href, "/operations");
  });

  it("keeps every previous destination so nothing is dropped", () => {
    const hrefs = new Set(navigationItems.map((item) => item.href));
    for (const href of [
      "/",
      "/dashboard",
      "/inbox",
      "/traction",
      "/business",
      "/finance",
      "/operator",
      "/workspaces",
      "/knowledge",
      "/memory",
      "/learning",
      "/designs",
      "/connectors",
      "/operations",
      "/compass",
    ]) {
      assert.ok(hrefs.has(href), `missing ${href}`);
    }
    // Automations and Activity were removed - they're now tabs in Operations
    assert.ok(!hrefs.has("/automations"), "Automations moved to Operations tab");
    assert.ok(!hrefs.has("/activity"), "Activity removed, redirects to Operations");
  });

  it("keeps leftover items in named sections rather than dropping them", () => {
    const byHref = new Map(navigationItems.map((item) => [item.href, item]));
    assert.equal(byHref.get("/inbox")?.section ?? "primary", "primary");
    assert.equal(byHref.get("/operator")?.section, "work");
    assert.equal(byHref.get("/connectors")?.section, "operations");
    assert.equal(byHref.get("/operations")?.section, "operations");
    assert.equal(byHref.get("/music")?.section, "footer");
    assert.equal(byHref.get("/compass")?.section, "footer");
  });
});
