import { describe, expect, it } from "vitest";
import { offlineResponse } from "./offline-page";

const ask = (path: string, method = "GET") =>
  offlineResponse(new Request(`https://klout.site${path}`, { method }));

describe("offline page", () => {
  it("shows only the logo on every page", async () => {
    for (const path of ["/", "/auth", "/dashboard", "/share/abc"]) {
      const res = ask(path);
      expect(res.status).toBe(200);
      const body = (await res.text()).split("<body>")[1];
      expect(body).toMatch(/^<img [^>]+><\/body>/);
    }
  });

  it("switches off the API", () => {
    expect(ask("/api/public/collect", "POST").status).toBe(404);
    expect(ask("/api/public/share").status).toBe(404);
    expect(ask("/_serverFn/x").status).toBe(404);
  });
});
