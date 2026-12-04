// C11 go-live: http goes to https everywhere but this machine.
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("C11 http to https", () => {
  it("moves a GET on the real host to https, keeping path and query", async () => {
    const res = await exports.default.fetch("http://coach.loredungeon.com/calendar?day=2026-12-04", { redirect: "manual" });
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://coach.loredungeon.com/calendar?day=2026-12-04");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("refuses a form sent over http instead of resending it", async () => {
    const res = await exports.default.fetch("http://coach.loredungeon.com/journal/2026-12-04", { method: "POST", redirect: "manual" });
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();
  });

  it("leaves localhost and https alone", async () => {
    const local = await exports.default.fetch("http://localhost:8789/health", { redirect: "manual" });
    expect(local.status).toBe(200);
    const secure = await exports.default.fetch("https://coach.loredungeon.com/help", { redirect: "manual" });
    expect(secure.status).toBe(200);
    expect(secure.headers.get("strict-transport-security")).toContain("max-age=31536000");
  });
});
