// Vercel serverless function: receives the contact form and emails it via Resend.
// Required environment variables (set in Vercel → Project → Settings → Environment Variables):
//   RESEND_API_KEY  – API key from https://resend.com
//   TO_EMAIL        – where requests are delivered
// Optional:
//   FROM_EMAIL      – sender; defaults to Resend's test sender until a domain is verified

const MAX_FILES = 5;
const MAX_TOTAL_BYTES = 3.5 * 1024 * 1024; // Vercel request body limit is 4.5 MB
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .slice(0, 5000);

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "method" });
  }

  const { RESEND_API_KEY, TO_EMAIL } = process.env;
  const FROM_EMAIL = process.env.FROM_EMAIL || "FE Alloy Website <onboarding@resend.dev>";
  if (!RESEND_API_KEY || !TO_EMAIL) {
    return res.status(500).json({ ok: false, error: "not_configured" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== "object") {
    return res.status(400).json({ ok: false, error: "bad_request" });
  }

  // Honeypot: real visitors never fill this hidden field.
  if (body.website) return res.status(200).json({ ok: true });

  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ ok: false, error: "invalid" });
  }

  const files = Array.isArray(body.images) ? body.images.slice(0, MAX_FILES) : [];
  let total = 0;
  const attachments = [];
  for (const f of files) {
    if (!f || !IMAGE_TYPES.includes(f.type) || typeof f.data !== "string") continue;
    total += Math.ceil((f.data.length * 3) / 4);
    if (total > MAX_TOTAL_BYTES) return res.status(413).json({ ok: false, error: "too_large" });
    attachments.push({
      filename: String(f.name || "image").replace(/[^\w.\-]+/g, "_").slice(0, 80),
      content: f.data,
    });
  }

  const rows = [
    ["Овог нэр / Name", name],
    ["Байгууллага / Company", body.company],
    ["И-мэйл / Email", email],
    ["Утас / Phone", body.phone],
    ["Үйлчилгээ / Service", body.service],
  ]
    .map(([k, v]) => `<tr><td style="padding:6px 12px;color:#56637a">${k}</td><td style="padding:6px 12px"><b>${esc(v) || "—"}</b></td></tr>`)
    .join("");

  const html = `
    <div style="font-family:Arial,sans-serif;color:#16233a">
      <h2 style="color:#0c2a5b">FE Alloy вэбсайтаас шинэ хүсэлт</h2>
      <table style="border-collapse:collapse">${rows}</table>
      <h3 style="margin-top:18px">Мессеж</h3>
      <p style="white-space:pre-wrap;background:#f5f8fc;padding:12px;border-radius:6px">${esc(body.message) || "—"}</p>
      <p style="color:#56637a;font-size:13px">Хавсаргасан зураг: ${attachments.length}</p>
    </div>`;

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: TO_EMAIL.split(",").map((s) => s.trim()),
        reply_to: email,
        subject: `Шинэ хүсэлт: ${name}${body.service ? " — " + body.service : ""}`.slice(0, 200),
        html,
        attachments,
      }),
    });
    if (!r.ok) {
      console.error("Resend error", r.status, await r.text());
      return res.status(502).json({ ok: false, error: "send_failed" });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("Resend request failed", e);
    return res.status(502).json({ ok: false, error: "send_failed" });
  }
};
