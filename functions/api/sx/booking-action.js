// /api/sx/booking-action?pi=…&k=…&a=book|hand : les deux boutons du mail « wallet Xclusive insuffisant » (réservé à Mathis).
//   a=book : relance la réservation tout de suite (même effet que la relance automatique, jamais deux réservations)
//   a=hand : « déjà réservé à la main » → demande une confirmation, puis verrouille ce paiement
// La clé k est propre à chaque paiement. Ouvrir un lien ne verrouille ni ne force jamais rien (les messageries ouvrent parfois
// les liens toutes seules) : ces deux actions passent par un bouton de cette page (POST).
import { actionKey, safeEqual } from '../../_sx.js';
import { confirmZiina, lockByHand, readPayment } from '../../_ziina.js';

const h = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const aed = m => (Number(m || 0) / 100).toFixed(2) + ' AED';

export async function onRequest({ env, request }) {
  if (!['GET', 'POST'].includes(request.method)) return new Response('', { status: 405 });
  const q = new URL(request.url).searchParams, pi = q.get('pi') || '', key = q.get('k') || '';
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(pi) || !safeEqual(key, await actionKey(env, pi))) return page('Lien invalide', '<p>Ce lien est incomplet ou n’est pas valable. Rouvrez-le depuis le mail d’alerte.</p>', 403);
  const post = request.method === 'POST';
  const act = post ? String((await request.formData().catch(() => new FormData())).get('do') || '') : q.get('a') || 'book';

  if (post && act === 'lock') {
    const ok = await lockByHand(env, pi);
    const m = (await readPayment(env, pi)).meta;
    return ok ? page('C’est noté', '<p>Le site ne réservera plus jamais ce paiement. Vous pouvez recharger le wallet sans risque de doublon.</p>' + details(m))
      : page('Pas enregistré', '<p>Le verrou n’a pas pu être écrit. <b>Ne rechargez pas le wallet</b> et réessayez dans une minute.</p>' + buttons(true), 503);
  }
  if (!post && act === 'hand') {
    const p = await readPayment(env, pi);
    if (!p.meta) return page('Paiement introuvable', '<p>Réessayez dans une minute.</p>', 503);
    return page('Déjà réservé à la main ?', '<p>Confirmez que vous avez déjà réservé cette sortie vous-même dans le portail Xclusive. Le site ne la réservera plus.</p>' + details(p.meta) + buttons(true));
  }

  const r = await confirmZiina(env, pi, null, { quiet: true, force: post && act === 'force' });
  const d = details(r.meta);
  if (r.state === 'paid_booked') return page('C’est réservé', '<p>' + (r.booking_id ? 'Réservation Xclusive #' + h(r.booking_id) + '. ' : '') + 'Le billet est dans « My Bookings » sur le portail.</p>' + d);
  if (r.state === 'paid_test') return page('Mode test', '<p>Paiement test : rien n’est réservé.</p>' + d);
  if (r.state === 'refunded') return page('Client remboursé', '<p>Xclusive a refusé la réservation (sortie complète, partie, ou prix changé). Le client a été remboursé automatiquement.</p>' + d);
  if (r.state === 'refund_failed') return page('À rembourser à la main', '<p>Xclusive a refusé la réservation et le remboursement automatique n’a pas marché. Remboursez le client dans Ziina.</p>' + d);
  if (r.code === 'payment_required') return page('Wallet encore insuffisant', '<p>Il faut au moins <b>' + aed(r.meta.b2b) + '</b> sur le wallet Xclusive. Rechargez, puis appuyez sur « Réessayer ».</p>' + d + retry());
  if (r.code === 'maybe_by_hand') return page('Déjà réservé ?', '<p>La réservation Xclusive <b>#' + h(r.booking_id) + '</b> a le même départ et le même prix. Est-ce ce client ?</p>' + d + buttons(true, true));
  if (r.state === 'retry') return page('Pas encore', '<p>Le service ne répond pas pour le moment. Rien n’a été réservé. Réessayez dans une minute.</p>' + d + retry());
  return page('Rien à réserver', '<p>Ce paiement n’est pas terminé ou n’existe plus.</p>' + d);
}

function details(m) {
  if (!m) return '';
  const row = (k, v) => '<tr><td>' + k + '</td><td>' + h(v) + '</td></tr>';
  return '<table>' + row('Client', m.n) + row('Sortie', m.pr) + row('Date', m.d + ' à ' + m.t) + row('Personnes', Number(m.a) + Number(m.c)) + row('Payé par le client', aed(Number(m.retail) + Number(m.fee))) + row('Prix Xclusive', aed(m.b2b)) + '</table>';
}
const btn = (v, t, c) => '<form method="post"><button name="do" value="' + v + '" class="' + c + '">' + t + '</button></form>';
const retry = () => '<p><a class="b g" href="">Réessayer</a></p>';
const buttons = (lock, force) => (lock ? btn('lock', 'Oui, déjà réservé à la main', 'b g') : '') + (force ? btn('force', 'Non, c’est un autre client : réserver', 'b') : '');

function page(title, body, status = 200) {
  return new Response('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + title + ' | Yacht Research</title><style>' +
    'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0a08;color:#f3eee4;font:16px/1.55 Arial,sans-serif}main{width:min(480px,100% - 40px);padding:32px 0}' +
    'small{color:#c9a84c;letter-spacing:3px;text-transform:uppercase;font-size:11px}h1{font:400 30px/1.2 Georgia,serif;margin:12px 0}table{width:100%;border-collapse:collapse;margin:20px 0}td{padding:10px 0;border-bottom:1px solid #2a2519;font-size:14px}td:last-child{text-align:right}td:first-child{color:#c9a84c}' +
    '.b{display:block;box-sizing:border-box;width:100%;padding:15px;margin:0 0 12px;border:1px solid #c9a84c;border-radius:999px;background:none;color:#e6cf8a;font:600 15px Arial,sans-serif;text-align:center;text-decoration:none;cursor:pointer}.g{background:#c9a84c;color:#0b0a08}form{margin:0}' +
    '</style></head><body><main><small>Yacht Research</small><h1>' + title + '</h1>' + body + '</main></body></html>',
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'same-origin' } });
}
