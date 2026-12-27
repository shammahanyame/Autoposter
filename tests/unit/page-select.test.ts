import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../../src/db/db.js";
import { getToken } from "../../src/db/tokens.js";
import { startPageSelection, getPendingPages, finishPageSelection } from "../../src/facebook/oauth.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kebay-pagesel-"));
  process.env.DATA_DIR = dir;
  process.env.TOKEN_ENCRYPTION_KEY = "8836ccc089774dfbde8928d6a8b71a7727e43583420665dfddccf2ef0aadf38f";
  closeDb();
  getDb();
});

afterEach(() => {
  closeDb();
  vi.unstubAllGlobals();
});

describe("page selection", () => {
  it("lets the user choose which page to connect", async () => {
    const mockFetch = vi.fn(async (url: any) => {
      const u = String(url);
      if (u.includes("oauth/access_token")) {
        if (u.includes("fb_exchange_token")) return { ok: true, json: async () => ({ access_token: "longtok", expires_in: 3600 }) };
        return { ok: true, json: async () => ({ access_token: "shorttok" }) };
      }
      if (u.includes("/me/accounts")) {
        return { ok: true, json: async () => ({ data: [
          { id: "P1", name: "Page One", access_token: "tok1", tasks: ["CREATE_CONTENT"] },
          { id: "P2", name: "Page Two", access_token: "tok2", tasks: ["CREATE_CONTENT"] },
        ] }) };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", mockFetch);

    const { selectionId, pages } = await startPageSelection("APP", "SECRET", "CODE", "http://cb");
    expect(pages.map((p) => p.id)).toEqual(["P1", "P2"]);
    expect(getPendingPages(selectionId)?.length).toBe(2);

    const res = finishPageSelection(selectionId, "P2");
    expect(res.pageId).toBe("P2");
    expect(getToken("facebook_page_id")).toBe("P2");
    expect(getToken("facebook_page_name")).toBe("Page Two");
    expect(getPendingPages(selectionId)).toBeNull();
  });
});
