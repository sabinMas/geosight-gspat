import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DiscoveryTourCard } from "@/components/Discoveries/DiscoveryTourCard";
import { LIDAR_DISCOVERIES } from "@/lib/lidar-discoveries";

let mockQuery = "";
jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mockQuery) }));

/** What is there before any effect has run. */
const firstRender = (query: string) => {
  mockQuery = query;
  return renderToStaticMarkup(createElement(DiscoveryTourCard, { onGo: () => undefined }));
};

describe("the discovery tour's card", () => {
  it("shows on the first render, so a fast brief can't open the phone's sheet over the map first", () => {
    expect(firstRender(`discovery=${LIDAR_DISCOVERIES[0].id}`)).toContain(LIDAR_DISCOVERIES[0].name);
  });

  it("stays away without a discovery in the link", () => {
    expect(firstRender("")).toBe("");
    expect(firstRender("discovery=nowhere")).toBe("");
  });
});
