import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CATALOG_PAGE_SIZES, DEFAULT_CATALOG_PAGE_SIZE, catalogRange } from "../composio-model";

describe("the Composio catalog, a few apps at a time", () => {
  it("shows five by default, and ten at most", () => {
    assert.equal(DEFAULT_CATALOG_PAGE_SIZE, 5);
    assert.deepEqual([...CATALOG_PAGE_SIZES], [5, 10]);
  });

  it("says which apps are on screen, out of how many", () => {
    assert.equal(catalogRange({ page: 0, pageSize: 5, shown: 5, total: 1728 }), "1–5 of 1 728 apps");
    assert.equal(catalogRange({ page: 2, pageSize: 10, shown: 4, total: 24 }), "21–24 of 24 apps");
  });

  it("stays plain when there is one app, or no total", () => {
    assert.equal(catalogRange({ page: 0, pageSize: 5, shown: 1, total: 1 }), "1 app");
    assert.equal(catalogRange({ page: 1, pageSize: 5, shown: 5, total: undefined }), "6–10");
  });
});
