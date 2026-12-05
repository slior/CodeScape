import { describe, expect, jest, test } from "@jest/globals";
import type { CityStructure } from "@sw3d/model";
import type { PortalLayout } from "./portals.js";

type Event =
  | { readonly call: "placePortals"; readonly result: PortalLayout }
  | { readonly call: "routePortal"; readonly marker: { readonly x: number; readonly z: number } };

const events: Event[] = [];
const portals = await import("./portals.js");
const roads = await import("./roads.js");
jest.unstable_mockModule("./portals.js", () => ({
  ...portals,
  placePortals: (...args: Parameters<typeof portals.placePortals>) => {
    const result = portals.placePortals(...args);
    events.push({ call: "placePortals", result });
    return result;
  },
}));
jest.unstable_mockModule("./roads.js", () => ({
  ...roads,
  routePortal: (...args: Parameters<typeof roads.routePortal>) => {
    events.push({ call: "routePortal", marker: { x: args[1].x, z: args[1].z } });
    return roads.routePortal(...args);
  },
}));
const { layout } = await import("./layout.js");

function cityWithPortals(): CityStructure {
  return {
    version: 1,
    name: "demo",
    nodes: [
      { id: "city", kind: "city", name: "demo", parentId: null, path: "", mass: 0 },
      { id: "lodash", kind: "portal", name: "lodash", parentId: "city", path: "", mass: 0 },
      { id: "react", kind: "portal", name: "react", parentId: "city", path: "", mass: 0 },
      { id: "a", kind: "box", name: "a", parentId: "city", path: "a", mass: 0 },
      { id: "b", kind: "box", name: "b", parentId: "city", path: "b", mass: 0 },
    ],
    edges: [
      { id: "road-ab", kind: "road", parentId: "city", from: "a", to: "b", weight: 1 },
      { id: "portal-a", kind: "portal", parentId: "city", from: "a", to: "lodash", weight: 1 },
      { id: "portal-b", kind: "portal", parentId: "city", from: "b", to: "react", weight: 1 },
    ],
    warnings: [],
  };
}

describe("layout call order", () => {
  test("[018.4] seats portal markers before any portal path is searched, and routes to the seated marker", () => {
    layout(cityWithPortals());
    const routed = events.filter((event) => event.call === "routePortal");
    expect(routed).toHaveLength(2);
    const firstPlace = events.findIndex((event) => event.call === "placePortals");
    const firstRoute = events.findIndex((event) => event.call === "routePortal");
    expect(firstPlace).toBeGreaterThanOrEqual(0);
    expect(firstPlace).toBeLessThan(firstRoute);
    for (const [index, event] of events.entries()) {
      if (event.call !== "routePortal") continue;
      const seated = events
        .slice(0, index)
        .filter((earlier) => earlier.call === "placePortals")
        .flatMap((earlier) =>
          earlier.result.portals.map((portal) => ({
            x: portals.roundCoord(earlier.result.contentOffset + portal.centerX),
            z: portals.roundCoord(earlier.result.contentOffset + portal.centerZ),
          })),
        );
      expect(seated).toContainEqual(event.marker);
    }
  });
});
