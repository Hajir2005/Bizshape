// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker/contact.mjs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const valid = { name: "Jane Smith", email: "jane@example.com", company: "Acme", service: "New website", message: "Hello\nthere" };

// ── The Worker behind /api/contact ──
function setup({ send = async () => ({ messageId: "m1" }), allowed = true } = {}) {
  const sent = [];
  const keys = [];
  const env = {
    CONTACT_TO: "owner@example.com",
    EMAIL: { send: async (mail) => { sent.push(mail); return send(); } },
    CONTACT_LIMIT: { limit: async ({ key }) => { keys.push(key); return { success: allowed }; } },
  };
  return { env, sent, keys };
}
const call = async (env, body, init = {}) => {
  const res = await worker.fetch(new Request("https://www.bizshape.com/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7" },
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  }), env);
  return { status: res.status, data: await res.json() };
};

test("a valid message is emailed to the secret address, with the visitor as reply-to", async () => {
  const { env, sent, keys } = setup();
  assert.deepEqual(await call(env, { ...valid, email: "  jane@example.com " }), { status: 200, data: { ok: true } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "owner@example.com");
  assert.equal(sent[0].from.email, "website@bizshape.com");
  assert.equal(sent[0].replyTo, "jane@example.com");
  assert.equal(sent[0].subject, "Website enquiry from Jane Smith");
  for (const text of ["Jane Smith", "jane@example.com", "Acme", "New website", "Hello\nthere"]) assert.ok(sent[0].text.includes(text));
  assert.deepEqual(keys, ["203.0.113.7"]);
});

test("company and service are optional", async () => {
  const { env, sent } = setup();
  const { name, email, message } = valid;
  assert.equal((await call(env, { name, email, message })).status, 200);
  assert.equal(sent.length, 1);
});

for (const [label, change, field] of [
  ["missing name", { name: undefined }, "name"],
  ["blank name", { name: "   " }, "name"],
  ["name over 100", { name: "a".repeat(101) }, "name"],
  ["line break in name", { name: "Jane\r\nBcc: x@example.com" }, "name"],
  ["missing email", { email: "" }, "email"],
  ["email the browser accepts but mail does not", { email: "jane@gmail" }, "email"],
  ["two email addresses", { email: "a@example.com,b@example.com" }, "email"],
  ["line break in email", { email: "a@example.com\nBcc: b@example.com" }, "email"],
  ["non-text company", { company: { a: 1 } }, "company"],
  ["service over 100", { service: "a".repeat(101) }, "service"],
  ["blank message", { message: " \n " }, "message"],
  ["message over 5000", { message: "a".repeat(5001) }, "message"],
]) {
  test(`invalid input is refused and names the field: ${label}`, async () => {
    const { env, sent } = setup();
    const { status, data } = await call(env, { ...valid, ...change });
    assert.equal(status, 400);
    assert.equal(data.field, field);
    assert.ok(data.error);
    assert.equal(sent.length, 0);
  });
}

test("the longest allowed name and message are accepted", async () => {
  const { env, sent } = setup();
  assert.equal((await call(env, { ...valid, name: "a".repeat(100), message: "é".repeat(5000) })).status, 200);
  assert.equal(sent.length, 1);
});

test("malformed, oversized, non-JSON and non-POST requests send nothing", async () => {
  const { env, sent } = setup();
  assert.equal((await call(env, "{nope")).status, 400);
  assert.equal((await call(env, "null")).status, 400);
  assert.equal((await call(env, { ...valid, junk: "a".repeat(40_000) })).status, 413);
  assert.equal((await call(env, valid, { headers: { "content-type": "text/plain" } })).status, 415);
  assert.equal((await call(env, valid, { method: "GET", body: undefined })).status, 405);
  assert.equal(sent.length, 0);
});

test("a visitor over the rate limit is refused", async () => {
  const { env, sent } = setup({ allowed: false });
  const { status, data } = await call(env, valid);
  assert.equal(status, 429);
  assert.ok(data.error);
  assert.equal(sent.length, 0);
});

test("a failed send is an error, and no address reaches the reply or the logs", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { env } = setup({ send: async () => { throw Object.assign(new Error("owner@example.com refused"), { code: "E_DELIVERY_FAILED" }); } });
  const { status, data } = await call(env, valid);
  assert.equal(status, 502);
  assert.equal(data.ok, undefined);
  const seen = JSON.stringify([data, log.mock.calls.map((c) => c.arguments)]);
  assert.match(seen, /E_DELIVERY_FAILED/);
  assert.doesNotMatch(seen, /owner@example|jane@example/);
});

test("a missing destination secret is an error, not a silent success", async (t) => {
  t.mock.method(console, "error", () => {});
  const { env, sent } = setup();
  delete env.CONTACT_TO;
  assert.equal((await call(env, valid)).status, 502);
  assert.equal(sent.length, 0);
});

test("IPv6 visitors are limited by their /64, compressed or not", async () => {
  const { env, keys } = setup();
  for (const ip of ["2001:db8::a:1:1:1", "2001:db8::b:1:1:1", "2001:db8:0:0:9:9:9:9", "2001:db8:0:1::1"]) {
    await call(env, valid, { headers: { "content-type": "application/json", "cf-connecting-ip": ip } });
  }
  assert.deepEqual(keys, ["2001:db8:0:0", "2001:db8:0:0", "2001:db8:0:0", "2001:db8:0:1"]);
});

// ── The form's own script, taken from the page ──
test("the form on the page is wired to its script and announces its status", () => {
  const form = html.match(/<form [\s\S]*?<\/form>/)[0];
  assert.match(form, /^<form [^>]*method="post" onsubmit="handleSubmit\(event\)">/);
  assert.match(form, /<p class="form-status" role="status"><\/p>/);
  for (const name of Object.keys(valid)) assert.ok(form.includes(`name="${name}"`), name);
});

function page(fetch, values = { ...valid }) {
  const source = html.match(/async function handleSubmit\(e\) \{[\s\S]*?\n    \}/)?.[0];
  assert.ok(source, "handleSubmit not found in index.html");
  const button = { disabled: false };
  const status = { textContent: "", className: "" };
  const form = { resets: 0, reset() { this.resets++; }, querySelector: (s) => (s === "button[type=\"submit\"]" ? button : status) };
  class FormData { *[Symbol.iterator]() { yield* Object.entries(values); } }
  const handleSubmit = new Function("fetch", "FormData", `${source}; return handleSubmit;`)(fetch, FormData);
  return { form, button, status, submit: () => handleSubmit({ preventDefault() {}, target: form }) };
}
const reply = (status, data) => async () => new Response(JSON.stringify(data), { status });

test("the form thanks the visitor and clears only after the server confirms", async () => {
  let confirm;
  const calls = [];
  const p = page((url, init) => { calls.push([url, init]); return new Promise((r) => { confirm = r; }); });
  const done = p.submit();
  assert.doesNotMatch(p.status.textContent, /thanks/i);
  assert.equal(p.form.resets, 0);
  assert.equal(p.button.disabled, true);
  await p.submit(); // a second press while sending does nothing
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "/api/contact");
  assert.deepEqual(JSON.parse(calls[0][1].body), valid);
  confirm(new Response('{"ok":true}'));
  await done;
  assert.match(p.status.textContent, /thanks/i);
  assert.equal(p.form.resets, 1);
  assert.equal(p.button.disabled, false);
});

test("text typed while the message is sending is not cleared", async () => {
  const values = { ...valid };
  const p = page(async () => { values.message += " and more"; return new Response('{"ok":true}'); }, values);
  await p.submit();
  assert.match(p.status.textContent, /thanks/i);
  assert.equal(p.form.resets, 0);
});

for (const [label, fetch, expected] of [
  ["a refused field", reply(400, { error: "Please check your email.", field: "email" }), /check your email/],
  ["a failed send", reply(502, { error: "x" }), /hello@bizshape\.com/],
  ["no connection", async () => { throw new TypeError("offline"); }, /hello@bizshape\.com/],
  ["a non-JSON error page", async () => new Response("<html>", { status: 405 }), /hello@bizshape\.com/],
  ["a 200 that does not confirm", async () => new Response("<html>"), /hello@bizshape\.com/],
]) {
  test(`the form keeps the text and shows an error on ${label}`, async () => {
    const p = page(fetch);
    await p.submit();
    assert.match(p.status.textContent, expected);
    assert.doesNotMatch(p.status.textContent, /thanks/i);
    assert.equal(p.form.resets, 0);
    assert.equal(p.button.disabled, false);
  });
}
