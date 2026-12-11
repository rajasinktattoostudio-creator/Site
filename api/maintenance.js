/* ============================================================
   GET /api/maintenance  (run once a day by Vercel Cron, see vercel.json)
   1. Touches Supabase so a free project does not go to sleep from inactivity.
   2. Deletes concept images older than RETENTION_DAYS.
   ============================================================ */
const BUCKET = 'concepts';
const RETENTION_DAYS = 90;

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY, CRON_SECRET } = process.env;
  if (CRON_SECRET && req.headers.authorization !== `Bearer ${CRON_SECRET}`) return res.status(401).json({ error: 'Unauthorized' });
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return res.status(500).json({ error: 'Not configured' });

  const h = { apikey: SUPABASE_SERVICE_KEY, 'Content-Type': 'application/json' };
  if (SUPABASE_SERVICE_KEY.startsWith('eyJ')) h.Authorization = `Bearer ${SUPABASE_SERVICE_KEY}`;
  const list = async (prefix) => {
    const r = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST', headers: h, body: JSON.stringify({ prefix, limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!r.ok) throw new Error('list ' + r.status);
    return r.json();
  };
  try {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 86400000).toISOString().slice(0, 10);
    const top = await list('');
    let deleted = 0;
    for (const f of top) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f.name) || f.name >= cutoff) continue;
      const files = await list(f.name);
      const paths = files.map((x) => `${f.name}/${x.name}`);
      if (!paths.length) continue;
      const d = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: h, body: JSON.stringify({ prefixes: paths }) });
      if (d.ok) deleted += paths.length;
    }
    return res.status(200).json({ ok: true, deleted, cutoff });
  } catch (e) {
    console.error('maintenance error', e && e.message);
    return res.status(502).json({ error: 'Maintenance failed' });
  }
};
