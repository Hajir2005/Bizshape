// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("index.html loads the LiveChat widget with the Bizshape project key before </body>", () => {
  const tag = '<script src="https://chat.hajir.pro/widget.js" data-project="pk_31b93eea011ae1e3abc3740fcea40fe6" async></script>';
  const at = html.indexOf(tag);
  assert.ok(at > -1, "widget script tag missing");
  assert.ok(at < html.indexOf("</body>"), "widget tag must sit inside <body>");
});

test("index.html has a mobile viewport and no CSP meta that would block the widget", () => {
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.doesNotMatch(html, /http-equiv=["']Content-Security-Policy/i);
});
