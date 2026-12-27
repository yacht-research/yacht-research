// POST /api/sx/xclusive-webhook : notifications signées du portail Xclusive (changement de statut d'une réservation).
// URL à saisir dans le portail : https://yachtresearchgroup.com/api/sx/xclusive-webhook
import { json, hmacHex, safeEqual, notify, xc } from '../../_sx.js';

export async function onRequestPost({ env, request, waitUntil }) {
  const raw = await request.text();
  const ts = request.headers.get('X-Xclusive-Timestamp') || '';
  const sig = request.headers.get('X-Xclusive-Signature') || '';
  if (!env.XCLUSIVE_WEBHOOK_SECRET || !ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return json({ error: 'rejected' }, 401);
  const expected = 'v1=' + await hmacHex(env.XCLUSIVE_WEBHOOK_SECRET, ts + '.' + raw);
  if (!safeEqual(sig, expected)) return json({ error: 'rejected' }, 401);
  let ev; try { ev = JSON.parse(raw); } catch (e) { return json({ error: 'invalid' }, 400); }
  // Seuls les changements de réservation intéressent Yacht Research (les disponibilités sont relues en direct)
  if (ev.type === 'booking.updated' && ev.data) {
    waitUntil((async () => {
      // Référence et prix : ils permettent de reconnaître une réservation faite à la main pour un client déjà payé sur le site
      const b = await xc(env, '/bookings/' + encodeURIComponent(ev.data.booking_id), { retries: 2 });
      const more = b.ok ? { xc_reference: String(b.data.reference || ''), xc_total_aed: (Number(b.data.total_minor || 0) / 100).toFixed(2) } : {};
      await notify(env, { status: 'Xclusive update · booking #' + ev.data.booking_id + ' → ' + ev.data.status, event_id: String(ev.id), departure_id: String(ev.data.departure_id), ...more });
    })());
  }
  return json({ ok: true });
}
