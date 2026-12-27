import { describe, it, expect } from "vitest";
import { usableFactIds } from "../../src/pipeline/script-generator.js";

describe("usableFactIds", () => {
  it("excludes unconfirmed facts", () => {
    const facts = {
      facts: [
        { id: "live_fact", text: "live", status: "live" },
        { id: "coming_fact", text: "coming", status: "coming" },
        { id: "unconfirmed_fact", text: "unconfirmed", status: "unconfirmed" },
      ],
    } as any;
    const ids = usableFactIds(facts);
    expect(ids).toContain("live_fact");
    expect(ids).toContain("coming_fact");
    expect(ids).not.toContain("unconfirmed_fact");
  });
});
