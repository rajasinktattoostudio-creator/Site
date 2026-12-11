/* ============================================================
   POST /api/concept
   Receives a tattoo-concept image + details from the website,
   stores the image in Supabase Storage (private bucket) and
   emails the studio through Resend. Returns a link to the image
   that the website puts into the WhatsApp message.

   Secrets live in Vercel > Project > Settings > Environment Variables:
     SUPABASE_URL, SUPABASE_SERVICE_KEY, RESEND_API_KEY,
     STUDIO_EMAIL, MAIL_FROM (optional), ALLOWED_ORIGINS (optional)
   ============================================================ */
const crypto = require('crypto');

const BUCKET = 'concepts';
const MAX_BYTES = 2.5 * 1024 * 1024;
const LINK_DAYS = 30;
const hits = new Map();                       // very simple per-instance rate limit

const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function allowedOrigin(origin) {
  const list = (process.env.ALLOWED_ORIGINS || 'https://rajasinkstudio.com,https://www.rajasinkstudio.com')
    .split(',').map((s) => s.trim()).filter(Boolean);
  return !!origin && list.includes(origin);
}
function tooManyRequests(ip) {
  const now = Date.now(), windowMs = 10 * 60 * 1000, max = 6;
  const arr = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 500) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return arr.length > max;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY, RESEND_API_KEY, STUDIO_EMAIL, MAIL_FROM } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return res.status(500).json({ error: 'The server is not configured yet.' });
  if (!allowedOrigin(req.headers.origin)) return res.status(403).json({ error: 'Not allowed.' });

  const ip = String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || 'unknown').trim();
  if (tooManyRequests(ip)) return res.status(429).json({ error: 'Too many requests. Please try again in a few minutes.' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || typeof b !== 'object') return res.status(400).json({ error: 'Invalid request.' });
  if (b.website) return res.status(200).json({ ok: true });            // honeypot: bots fill this in

  const name = clean(b.name, 80), email = clean(b.email, 120), notes = clean(b.notes, 600);
  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'That email address does not look right.' });
  if (b.consent !== true) return res.status(400).json({ error: 'Please accept the consent box.' });
  const c = b.concept && typeof b.concept === 'object' ? b.concept : {};
  const concept = {
    area: clean(c.area, 60), design: clean(c.design, 60), size: clean(c.size, 20), ink: clean(c.ink, 30), body: clean(c.body, 80),
  };

  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(typeof b.image === 'string' ? b.image : '');
  if (!m) return res.status(400).json({ error: 'The concept image is missing.' });
  const bytes = Buffer.from(m[1], 'base64');
  if (bytes.length < 1000 || bytes.length > MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
    return res.status(400).json({ error: 'The concept image is not valid.' });

  const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`;
  // legacy service_role keys are JWTs (also sent as Bearer); the newer sb_secret_ keys go in the apikey header only
  const authHeaders = { apikey: SUPABASE_SERVICE_KEY };
  if (SUPABASE_SERVICE_KEY.startsWith('eyJ')) authHeaders.Authorization = `Bearer ${SUPABASE_SERVICE_KEY}`;
  let url = null;
  try {
    const up = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
      method: 'POST', headers: { ...authHeaders, 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }, body: bytes,
    });
    if (!up.ok) throw new Error('upload ' + up.status);
    const sg = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/${BUCKET}/${path}`, {
      method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: LINK_DAYS * 86400 }),
    });
    if (!sg.ok) throw new Error('sign ' + sg.status);
    const sj = await sg.json();
    const s = sj.signedURL || sj.signedUrl;
    if (!s) throw new Error('no signed url');
    url = /^https?:/.test(s) ? s : `${SUPABASE_URL}/storage/v1${s.startsWith('/') ? '' : '/'}${s}`;
  } catch (e) {
    console.error('storage error', e && e.message);
    return res.status(502).json({ error: 'Could not store the concept image.' });
  }

  let emailed = false;
  if (RESEND_API_KEY && STUDIO_EMAIL) {
    try {
      const rows = [['Name', name], ['Email', email || '—'], ['Area', concept.area || '—'], ['Design', concept.design || '—'],
        ['Size', concept.size || '—'], ['Ink', concept.ink || '—'], ['Body', concept.body || 'not shared'], ['Notes', notes || '—']];
      const html = `<div style="font-family:Arial,sans-serif;color:#15120D"><h2 style="margin:0 0 12px">New tattoo concept</h2>
        <table cellpadding="6" style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="color:#7a6f5a">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`).join('')}</table>
        <p><a href="${esc(url)}">Open the concept image</a> (link valid ${LINK_DAYS} days; the image is also attached)</p>
        <p style="color:#7a6f5a;font-size:12px">The customer was also sent to WhatsApp with this link. Reply to this email to answer them if they gave an address.</p></div>`;
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: MAIL_FROM || 'Rajas Ink Concepts <onboarding@resend.dev>', to: [STUDIO_EMAIL], reply_to: email || undefined,
          subject: `New tattoo concept from ${name}${concept.area ? ' — ' + concept.area : ''}`, html,
          attachments: [{ filename: 'tattoo-concept.jpg', content: m[1] }],
        }),
      });
      emailed = r.ok;
      if (!r.ok) console.error('resend error', r.status);
    } catch (e) { console.error('resend exception', e && e.message); }
  }
  return res.status(200).json({ ok: true, url, emailed });
};
