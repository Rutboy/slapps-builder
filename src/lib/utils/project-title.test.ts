// @vitest-environment jsdom

import { expect, it } from "vitest";
import { projectTitleFromHTML } from "./project-title";

it("uses application-name for a placeholder title", () => {
  expect(
    projectTitleFromHTML(
      '<title>Untitled</title><meta name="application-name" content=" Income &amp; expenses ">',
    ),
  ).toBe("Income & expenses");
  expect(projectTitleFromHTML("<title> Static app </title>")).toBeUndefined();
});

it("treats escaped markup as text and ignores SVG titles", () => {
  expect(
    projectTitleFromHTML(
      "<svg><title>Icon</title></svg><title>Expenses &lt; 100 ₽</title>",
    ),
  ).toBe("Expenses < 100 ₽");
});

it("bounds Unicode titles without splitting surrogate pairs", () => {
  const prefix = "A".repeat(79);
  expect(projectTitleFromHTML("<title>" + prefix + "🧮🧮</title>")).toBe(
    prefix + "🧮",
  );
});
