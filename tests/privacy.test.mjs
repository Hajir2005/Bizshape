// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8");
const pages = readdirSync(root).filter((file) => file.endsWith(".html"));
// GitHub Pages serves privacy.html at /privacy.
const html = existsSync(new URL("privacy.html", root)) ? read("privacy.html") : "";
const text = html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

test("every page links to /privacy from its footer", () => {
  assert.ok(pages.includes("privacy.html"));
  for (const page of pages) {
    const footer = read(page).match(/<footer[\s\S]*<\/footer>/)?.[0] ?? "";
    assert.match(footer, /<a href="\/privacy">Privacy<\/a>/, page);
  }
});

test("the only email address on the page is the published one", () => {
  const found = new Set(html.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g));
  assert.deepEqual([...found], ["hello@bizshape.com"]);
});

test("links back to the home page point at sections that exist", () => {
  const home = read("index.html");
  const ids = [...html.matchAll(/href="\/#([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length > 0);
  for (const id of ids) assert.ok(home.includes(`id="${id}"`), id);
});

for (const [fact, pattern] of [
  ["the form is limited by IP address", /IP address.{0,80}five/],
  ["the analytics on the site", /Cloudflare Web Analytics/],
  ["the outside sources of fonts and photos", /Google Fonts.*Unsplash/],
  ["the chat's browser storage", /random ID.{0,60}local storage/],
  ["the details the chat may ask for", /may ask for your name and email address, and optionally your phone number/],
  ["the AI provider", /Claude.*Anthropic/],
  ["photos are not sent to the AI", /Photos are not sent to it/],
  ["photos keep their saved location", /Photos are kept as you send them, including any location saved in the file/],
  ["who sees the details", /team.{0,40}admins.{0,60}see/],
  ["the 90-day deletion", /90 days after the last message of your latest chat/],
  ["the copies it does not cover", /does not cover copies in alerts, emails already sent or backups, or those made for the AI replies/],
  ["how long our AI server keeps its copy", /saves a copy of each AI conversation, including any details sent with it\. This copy is normally deleted within about 8 days of the last message in that conversation/],
  ["that deleting a chat leaves that copy", /Asking us to delete a chat does not remove this copy sooner/],
  ["no period for Anthropic's own copy", /Anthropic, may keep its own copy, and we do not know for how long\./],
]) test(`the page states ${fact}`, () => assert.match(text, pattern));

test("the chat section links Cloudflare's Turnstile addendum, as invisible mode requires", () => {
  assert.match(html, /<a href="https:\/\/www\.cloudflare\.com\/turnstile-privacy-policy\/">/);
});

test("the chat section gives no period but the chat's and our AI server's", () => {
  const chat = text.slice(text.indexOf("Live chat and AI replies"), text.indexOf("Cookies, browser storage and analytics"));
  assert.deepEqual([...new Set(chat.match(/\d+ (day|month|year)s?/g))], ["90 days", "8 days"]);
});
