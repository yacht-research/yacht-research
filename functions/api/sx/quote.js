// POST /api/sx/quote {departure_id, date, adults, children} → prix client total (AED), frais de carte compris,
// et le prix public de référence (barré sur le site, sans nommer l'opérateur)
// Le devis Xclusive est gardé 5 min par départ et nombre de personnes : le même formulaire rouvert ou plusieurs
// clients sur le même départ ne refont pas de demande. Si Xclusive répond « trop de demandes », on retente
// (jusqu'à 3 fois) avant de répondre, pour ne pas afficher « prix indisponible » alors que le départ est ouvert.
import { json, xc, sellMinor, publicSlots, publicMinor, cardFeePct, int } from '../../_sx.js';

const QUOTE_KEY = 'https://sx-cache.yachtresearchgroup.com/quote/v1/';

export async function onRequestPost(ctx) {
  const { env, request } = ctx;
  let b; try { b = await request.json(); } catch (e) { return json({ error: 'invalid_body' }, 400); }
  const departure_id = int(b.departure_id, 1, 2147483647), adults = int(b.adults, 0, 20), children = int(b.children, 0, 20);
  if (!departure_id || adults === null || children === null || adults + children < 1 || adults + children > 20) return json({ error: 'invalid_guests' }, 400);

  const cache = caches.default, key = new Request(QUOTE_KEY + departure_id + '/' + adults + '/' + children);
  const quoteB2b = async () => {
    const hit = await cache.match(key);
    if (hit) return { ok: true, data: await hit.json() };
    const q = await xc(env, '/quote', { method: 'POST', body: { departure_id, adults, children, featured: false }, retries: 3 });
    if (q.ok) ctx.waitUntil(cache.put(key, new Response(JSON.stringify({ total_minor: q.data.total_minor }), { headers: { 'Cache-Control': 'max-age=300' } })));
    return q;
  };
  const [q, pub] = await Promise.all([quoteB2b(), publicSlots(env, ctx)]);
  if (!q.ok) return json({ error: q.code }, q.status >= 500 || q.code === 'rate_limited' ? 503 : 409);
  const was = publicMinor(pub[departure_id], adults, children);
  const slot = pub[departure_id];
  const { retail, fee } = sellMinor(env, q.data.total_minor, was, slot && slot[5]);
  return json({
    departure_id, adults, children, total_aed: retail / 100, card_fee_aed: fee / 100, card_fee_pct: cardFeePct(env), pay_aed: (retail + fee) / 100,
    was_aed: was && was > retail + fee ? was / 100 : null, currency: 'AED'
  });
}
