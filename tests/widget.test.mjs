// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("index.html loads the LiveChat widget with the Bizshape project key before </body>", () => {
  const tag = '<script src="https://chat.bizshape.com/widget.js" data-project="pk_31b93eea011ae1e3abc3740fcea40fe6" async></script>';
  const at = html.indexOf(tag);
  assert.ok(at > -1, "widget script tag missing");
  assert.ok(at < html.indexOf("</body>"), "widget tag must sit inside <body>");
});

test("index.html has a mobile viewport and no CSP meta that would block the widget", () => {
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.doesNotMatch(html, /http-equiv=["']Content-Security-Policy/i);
});

// GitHub Pages serves every tracked file outside dot-folders (tests/ included), so the
// needle is assembled rather than written out, or this file would fail its own scan.
const owner = ["h", "a", "j", "i", "r"].join("");

test("nothing the site serves names the owner: BizShape is the public identity", () => {
  const root = new URL("..", import.meta.url);
  const served = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter((f) => f && !f.split("/").some((part) => part.startsWith(".") || part.startsWith("_")));
  assert.ok(served.includes("index.html"), "git ls-files found no site files");
  const hits = served.filter((f) => readFileSync(new URL(f, root), "latin1").toLowerCase().includes(owner));
  assert.deepEqual(hits, []);
});
