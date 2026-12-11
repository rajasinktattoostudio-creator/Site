/* ============================================================
   Step 4: save the concept and send it to the studio
   - composeConceptImage(): the 3D view + a caption strip -> one picture
   - save(): share sheet on phones ("Save Image"), download on computers
   - open(): booking form -> /api/concept -> WhatsApp message
   ============================================================ */
const STUDIO_WHATSAPP = '6282341663396';        // +62 823-4166-3396
const ENDPOINT = '/api/concept';

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
}

const loadImage = (src) => new Promise((res) => { const i = new Image(); const t = setTimeout(() => res(null), 4000); i.onload = () => { clearTimeout(t); res(i); }; i.onerror = () => { clearTimeout(t); res(null); }; i.src = src; });

/** One picture: the current 3D view on top, a caption strip with the details below. */
export async function composeConceptImage(glCanvas, c, includeBody) {
  const W = 1080, H = 1380, S = 250, VH = H - S;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const g = x.createRadialGradient(W / 2, VH * 0.38, 40, W / 2, VH * 0.38, H);
  g.addColorStop(0, '#34291c'); g.addColorStop(0.55, '#1d1812'); g.addColorStop(1, '#120f0b');
  x.fillStyle = g; x.fillRect(0, 0, W, H);

  const gw = glCanvas.width || 1, gh = glCanvas.height || 1, k = Math.min(W / gw, VH / gh);
  x.drawImage(glCanvas, (W - gw * k) / 2, (VH - gh * k) / 2, gw * k, gh * k);

  x.fillStyle = '#ECE2CE'; x.fillRect(0, VH, W, S);
  x.fillStyle = '#B79355'; x.fillRect(0, VH, W, 5);
  try { await Promise.all([document.fonts.load('600 40px Fraunces'), document.fonts.load('500 28px Manrope')]); } catch { /* fonts are optional */ }

  const logo = await loadImage('assets/images/logo.png');
  let tx = 48;
  if (logo) { const lh = 150, lw = (logo.width / logo.height) * lh; x.drawImage(logo, 40, VH + 50, lw, lh); tx = 40 + lw + 36; }
  x.fillStyle = '#15120D'; x.textBaseline = 'alphabetic';
  x.font = "600 42px Fraunces, Georgia, serif";
  x.fillText([c.design, c.zoneLabel].filter(Boolean).join('  \u00B7  ') || 'Tattoo concept', tx, VH + 90, W - tx - 40);
  x.fillStyle = '#4a3f2d'; x.font = "500 29px Manrope, Arial, sans-serif";
  x.fillText(`${c.sizeCm} cm  \u00B7  ${c.inkName} ink`, tx, VH + 134, W - tx - 40);
  if (includeBody && c.body) x.fillText(c.bodyLine, tx, VH + 174, W - tx - 40);
  x.fillStyle = '#7a6f5a'; x.font = "italic 22px Manrope, Arial, sans-serif";
  x.fillText('Concept preview only \u2014 final design, size and placement are agreed with your artist.', 40, VH + S - 28, W - 80);
  x.textAlign = 'right'; x.font = "500 22px 'JetBrains Mono', monospace"; x.fillStyle = '#15120D';
  x.fillText('rajasinkstudio.com', W - 40, VH + 28 + 22);
  return cv;
}

const canvasToBlob = (cv, q = 0.9) => new Promise((res) => cv.toBlob((b) => res(b), 'image/jpeg', q));

export function whatsappLink({ name, concept, notes, includeBody, url }) {
  const lines = [
    'Hi Rajas Ink! I made a tattoo concept on your website.',
    `Name: ${name}`,
    `Area: ${concept.zoneLabel || '-'}`,
    `Design: ${concept.design || '-'} (${concept.sizeCm} cm, ${concept.inkName} ink)`,
  ];
  if (includeBody && concept.body) lines.push(`Body: ${concept.bodyLine}`);
  if (notes) lines.push(`Notes: ${notes}`);
  lines.push(url ? `Concept image: ${url}` : '(I will attach my concept image here.)');
  return `https://wa.me/${STUDIO_WHATSAPP}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function setupBooking({ capture, getConcept }) {
  const dialog = h('dialog', { class: 'pv-dialog', 'aria-labelledby': 'pv-dlg-title' });
  document.body.append(dialog);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  const close = () => { if (dialog.open) dialog.close(); };
  const show = () => { if (!dialog.open) (dialog.showModal ? dialog.showModal() : dialog.setAttribute('open', '')); };

  const info = (includeBody) => {
    const c = getConcept();
    return { ...c, bodyLine: `${c.body.sex === 'male' ? 'Male' : 'Female'}, ${c.body.height} cm, ${c.body.weight} kg`, body: includeBody ? c.body : null };
  };
  async function makeImage(includeBody) {
    const gl = capture();                               // renders a fresh frame and hands back the canvas
    return composeConceptImage(gl, info(includeBody), includeBody);
  }

  async function save() {
    const cv = await makeImage(false), blob = await canvasToBlob(cv, 0.92);
    const file = new File([blob], `rajas-ink-concept-${Date.now()}.jpg`, { type: 'image/jpeg' });
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'My tattoo concept' }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = h('a', { href: URL.createObjectURL(blob), download: file.name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function open() {
    const status = h('p', { class: 'pv-status', 'aria-live': 'polite' });
    const name = h('input', { type: 'text', id: 'bk-name', maxlength: 80, autocomplete: 'name', required: true });
    const email = h('input', { type: 'email', id: 'bk-email', maxlength: 120, autocomplete: 'email' });
    const notes = h('textarea', { id: 'bk-notes', maxlength: 600, rows: 3, placeholder: 'Anything the artist should know (optional)' });
    const body = h('input', { type: 'checkbox', id: 'bk-body', checked: true });
    const consent = h('input', { type: 'checkbox', id: 'bk-consent' });
    const trap = h('input', { type: 'text', name: 'website', tabindex: -1, autocomplete: 'off', class: 'pv-trap', 'aria-hidden': 'true' });
    const send = h('button', { type: 'submit', class: 'btn btn-brass', text: 'Send to the studio' });
    const cancel = h('button', { type: 'button', class: 'btn btn-ghost', text: 'Cancel', onclick: close });

    const form = h('form', { class: 'pv-form', novalidate: true },
      h('h2', { id: 'pv-dlg-title', text: 'Book your tattoo' }),
      h('p', { class: 'pv-note', text: 'We will receive your concept image and details by email and on WhatsApp, then get back to you to talk about your idea and set a date.' }),
      h('label', { for: 'bk-name', text: 'Your name' }), name,
      h('label', { for: 'bk-email', text: 'Email (optional, so we can reply there too)' }), email,
      h('label', { for: 'bk-notes', text: 'Message' }), notes,
      h('label', { class: 'pv-check', for: 'bk-body' }, body, h('span', { text: 'Include my height and weight, it helps the artist plan the size and placement' })),
      h('label', { class: 'pv-check', for: 'bk-consent' }, consent, h('span', { text: 'I agree that Rajas Ink stores this concept image and my details to review my request.' })),
      trap, status, h('div', { class: 'pv-dlg-actions' }, cancel, send));

    const setStatus = (t, bad) => { status.textContent = t; status.classList.toggle('pv-bad', !!bad); };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!name.value.trim()) { setStatus('Please enter your name.', true); name.focus(); return; }
      if (!consent.checked) { setStatus('Please tick the consent box to continue.', true); return; }
      send.disabled = true; cancel.disabled = true; setStatus('Preparing your concept\u2026');
      const includeBody = body.checked, c = info(includeBody);
      let cv;
      try { cv = await makeImage(includeBody); }
      catch (err) { send.disabled = cancel.disabled = false; setStatus('Sorry, the image could not be created. Please try again.', true); return; }
      setStatus('Sending\u2026');
      const payload = {
        name: name.value, email: email.value, notes: notes.value, consent: true, website: trap.value,
        image: cv.toDataURL('image/jpeg', 0.88),
        concept: { area: c.zoneLabel, design: c.design, size: `${c.sizeCm} cm`, ink: c.inkName, body: includeBody ? c.bodyLine : '' },
      };
      try {
        const r = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || 'Could not send.');
        done(whatsappLink({ name: name.value, concept: c, notes: notes.value, includeBody, url: j.url }), cv);
      } catch (err) {
        send.disabled = cancel.disabled = false;
        setStatus(`${err.message || 'Could not send.'} You can still save your concept and message us on WhatsApp.`, true);
        form.querySelector('.pv-fallback-actions')?.remove();
        form.append(h('div', { class: 'pv-fallback-actions' },
          h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Save my concept image', onclick: save }),
          h('a', { class: 'btn btn-ghost btn-sm', target: '_blank', rel: 'noopener', text: 'Open WhatsApp',
            href: whatsappLink({ name: name.value, concept: c, notes: notes.value, includeBody, url: null }) })));
      }
    });

    function done(waUrl, cv) {
      dialog.replaceChildren(h('div', { class: 'pv-form' },
        h('h2', { id: 'pv-dlg-title', text: 'Concept sent' }),
        h('p', { class: 'pv-note', text: 'Thank you! The studio has your concept. One last step: tap below to message us on WhatsApp with the link to your concept, and we will take it from there.' }),
        h('a', { class: 'btn btn-brass', target: '_blank', rel: 'noopener', href: waUrl, text: 'Continue on WhatsApp' }),
        h('div', { style: 'height:.6rem' }),
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Save a copy of my concept', onclick: save }),
        h('div', { style: 'height:.6rem' }),
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Close', onclick: close })));
    }

    dialog.replaceChildren(form);
    show();
    name.focus();
  }

  return { save, open, close };
}
