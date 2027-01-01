import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FlatMapNote } from "@/components/Globe/FlatMapNote";
import { copyLink, copyText } from "@/lib/copy-link";

describe("sharing a link", () => {
  it("says it worked", async () => {
    const written: string[] = [];
    const notice = await copyLink("https://example.test/explore?lat=1", {
      writeText: async (text) => void written.push(text),
    });
    expect(written).toEqual(["https://example.test/explore?lat=1"]);
    expect(notice).toEqual({ tone: "info", message: "Link copied" });
  });

  it("says how to copy by hand when the browser refuses or has no clipboard", async () => {
    const refused = await copyLink("x", { writeText: () => Promise.reject(new Error("no")) });
    const missing = await copyLink("x", undefined);
    for (const notice of [refused, missing]) {
      expect(notice.tone).toBe("warning");
      expect(notice.message).toMatch(/Copy the address/);
    }
  });
});

describe("copying the report", () => {
  it("tells a copy from a refusal", async () => {
    expect(await copyText("x", { writeText: async () => undefined })).toBe(true);
    expect(await copyText("x", { writeText: () => Promise.reject(new Error("no")) })).toBe(false);
    expect(await copyText("x", undefined)).toBe(false);
  });

  it("has a place on the panel to say it was refused", () => {
    const panel = readFileSync(join(process.cwd(), "src/components/Explore/GeoScribeReportPanel.tsx"), "utf8");
    expect(panel).not.toContain("clipboard.writeText");
    expect(panel).toMatch(/copyResult === "failed"[\s\S]*Couldn&apos;t copy the report/);
  });
});

describe("the 2D map's note", () => {
  const text = (globeFailed: boolean) =>
    renderToStaticMarkup(createElement(FlatMapNote, { globeFailed, onShowGlobe: () => {} }));

  it("offers the globe, and says so when the globe couldn't start", () => {
    expect(text(false)).toContain("Switch to 3D");
    expect(text(true)).toContain("couldn&#x27;t start here");
    expect(text(true)).toContain("Try 3D again");
  });

  it("has no button when trying again can't help", () => {
    expect(renderToStaticMarkup(createElement(FlatMapNote, { globeFailed: true }))).not.toContain("<button");
  });
});
