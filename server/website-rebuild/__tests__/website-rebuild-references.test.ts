import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { photographPage, REJECT_COOKIES } from "../references";

/** A page that shows only its cookie screen until the "no" button is pressed. */
function fakePage(parts: { text?: string; button?: string; blankUntilAnswered?: boolean }) {
  const state = { clicked: 0 };
  const page = {
    goto: async () => null,
    waitForTimeout: async () => undefined,
    evaluate: async (script: string) => (script.startsWith("document.body") ? (parts.text ?? "Welcome") : parts.blankUntilAnswered && state.clicked === 0 ? 0.97 : 0.4),
    screenshot: async () => Buffer.from("png"),
    getByRole: (_role: string, options: { name: RegExp }) => ({
      first: () => ({
        isVisible: async () => parts.button !== undefined && options.name.test(parts.button),
        click: async () => {
          state.clicked += 1;
        },
      }),
    }),
  };
  return { page: page as unknown as Parameters<typeof photographPage>[0], state };
}

describe("photographPage", () => {
  it("says no on a cookie screen, then photographs the page behind it", async () => {
    const { page, state } = fakePage({ button: "Reject analytics cookies and enter website", blankUntilAnswered: true });
    assert.ok(Buffer.isBuffer(await photographPage(page, "https://example.com/")));
    assert.equal(state.clicked, 1);
  });

  it("never accepts cookies, and gives the reason when only a blank screen is left", async () => {
    const { page, state } = fakePage({ button: "Accept & enter", blankUntilAnswered: true });
    await assert.rejects(photographPage(page, "https://example.com/"), /only a loading screen or an empty page showed/);
    assert.equal(state.clicked, 0);
  });

  it("stops at a bot wall without pressing anything", async () => {
    const { page, state } = fakePage({ text: "Performing security verification", button: "Reject all" });
    await assert.rejects(photographPage(page, "https://example.com/"), /the site blocks automatic visits/);
    assert.equal(state.clicked, 0);
  });

  it("knows a button that says no from one that does not", () => {
    for (const name of ["Reject all", "Decline", "Only necessary cookies", "Essential cookies only", "Continue without accepting"]) assert.match(name, REJECT_COOKIES);
    for (const name of ["Accept all", "Accept & enter", "Cookie settings", "Get a quote"]) assert.doesNotMatch(name, REJECT_COOKIES);
  });
});
