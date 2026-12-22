// POST /api/contact: emails the contact form on index.html to the owner.
// GitHub Pages serves the rest of the site. Deploy: npx wrangler deploy --cwd worker

const MAX_BODY = 32_000;
const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@([a-z0-9-]+\.)+[a-z0-9-]{2,}$/i;

const fail = (status, error, field) => Response.json({ error, field }, { status });

// An IPv6 visitor owns a whole /64, so only the first four groups count.
function visitorKey(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::").map((part) => (part ? part.split(":") : []));
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail] : head;
  return groups.slice(0, 4).join(":");
}

// The limits match the maxlength attributes in index.html.
function badField({ name, email, company, service, message }) {
  const line = (value, max) => value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
  if (!name || !line(name, 100)) return "name";
  if (!line(email, 254) || !EMAIL.test(email)) return "email";
  if (!line(company, 200)) return "company";
  if (!line(service, 100)) return "service";
  if (!message || message.length > 5000) return "message";
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST") return fail(405, "Use POST.");
    // JSON only: another site's page cannot post it here without a CORS preflight, which gets a 405.
    if (!request.headers.get("content-type")?.startsWith("application/json")) return fail(415, "Send JSON.");

    const key = visitorKey(request.headers.get("cf-connecting-ip") ?? "unknown");
    if (!(await env.CONTACT_LIMIT.limit({ key })).success) {
      return fail(429, "Too many messages. Please wait a minute and try again.");
    }

    if (Number(request.headers.get("content-length")) > MAX_BODY) return fail(413, "That message is too long.");
    const body = await request.text();
    if (body.length > MAX_BODY) return fail(413, "That message is too long.");
    let input;
    try {
      input = JSON.parse(body);
    } catch {}
    if (!input || typeof input !== "object") return fail(400, "That request could not be read.");

    const fields = {};
    for (const field of ["name", "email", "company", "service", "message"]) {
      const value = input[field] ?? "";
      if (typeof value !== "string") return fail(400, `Please check your ${field}.`, field);
      fields[field] = value.trim();
    }
    const bad = badField(fields);
    if (bad) return fail(400, `Please check your ${bad}.`, bad);

    try {
      if (!env.CONTACT_TO) throw Object.assign(new Error(), { code: "CONTACT_TO_MISSING" });
      await env.EMAIL.send({
        to: env.CONTACT_TO,
        from: { email: "website@bizshape.com", name: "BizShape website" },
        replyTo: fields.email,
        subject: `Website enquiry from ${fields.name}`,
        text: `Name: ${fields.name}\nEmail: ${fields.email}\nCompany: ${fields.company || "-"}\nNeeds: ${fields.service || "-"}\n\n${fields.message}\n`,
      });
    } catch (error) {
      // Only the code: the error text can contain an email address.
      console.error("contact send failed", error.code ?? error.name);
      return fail(502, "Your message could not be sent.");
    }
    return Response.json({ ok: true });
  },
};
