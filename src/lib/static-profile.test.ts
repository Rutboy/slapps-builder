import { expect, test } from "vitest";
import { staticProjectError } from "./static-profile";

test("only static projects with a root entry can launch", () => {
  expect(
    staticProjectError({ "index.html": "", "scripts/main.js": "" }),
  ).toBeUndefined();
  expect(
    staticProjectError({ "index.html": "", "package.json": "{}" }),
  ).toBeTruthy();
  expect(
    staticProjectError({ "index.html": "", "server/api.ts": "" }),
  ).toBeTruthy();
  expect(staticProjectError({ "pages/index.html": "" })).toBeTruthy();
});
