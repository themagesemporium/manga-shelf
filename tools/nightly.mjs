// Nightly job (GitHub Actions): refreshes the app's store snapshot and the Want List counts with no Claude usage.
// Needs repo secrets SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET (the "Mage Nightly" Dev Dashboard app, installed on the store).
// Gets a short-lived Admin API token with the client-credentials grant, then runs the same tools the browser uses
// (tools/snap-publish.js + snap-builder.js, tools/wantlist-build.js) through a window._api shim.
import fs from 'node:fs';
const SHOP = 'the-mages-emporium.myshopify.com', VER = '2026-10', ROOT = new URL('..', import.meta.url).pathname;
const out = (...a) => { console.log(...a); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, a.join(' ') + '\n\n'); };
const id = process.env.SHOPIFY_CLIENT_ID, secret = process.env.SHOPIFY_CLIENT_SECRET;
if (!id || !secret){ out('Missing SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET secrets.'); process.exit(1); }
const tr = await fetch(`https://${SHOP}/admin/oauth/access_token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }) });
const tj = await tr.json().catch(() => ({}));
if (!tj.access_token){ out('Could not get a store token:', tr.status, JSON.stringify(tj).slice(0, 300)); process.exit(1); }
const TOKEN = tj.access_token;
globalThis.window = globalThis;
// tools fetch repo files from raw.githubusercontent; serve them from this checkout instead (no CDN cache lag)
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { const s = String(u); const m = s.match(/^https:\/\/raw\.githubusercontent\.com\/themagesemporium\/manga-shelf\/main\/([^?]+)/); if (m) return new Response(fs.readFileSync(ROOT + m[1])); return realFetch(u, o); };
window._api = async (query, variables) => {
  for (let i = 0; i < 14; i++){ // patient: other shop jobs can use up Shopify's request allowance for a few minutes
    const r = await realFetch(`https://${SHOP}/admin/api/${VER}/graphql.json`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': TOKEN }, body: JSON.stringify({ query, variables }) });
    if (r.status === 429 || r.status >= 500){ await new Promise(z => setTimeout(z, Math.min(30000, 2000 * (i + 1)))); continue; }
    const j = await r.json(); if (j.errors && JSON.stringify(j.errors).includes('THROTTLED')){ await new Promise(z => setTimeout(z, Math.min(30000, 3000 * (i + 1)))); continue; }
    if (j.errors) console.log('GraphQL error:', JSON.stringify(j.errors).slice(0, 300));
    if (!j.data) throw new Error('Shopify refused: ' + JSON.stringify(j.errors || j).slice(0, 300)); // e.g. a missing scope; stop instead of looping
    return j;
  }
  throw new Error('Shopify API kept throttling');
};
const load = f => (0, eval)(fs.readFileSync(ROOT + 'tools/' + f, 'utf8'));
let failed = false;
// 1) store snapshot
// skip the upload when nothing but the build time changed (keeps Shopify Files tidy and spares customers a re-download)
const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => k !== 'at').map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
load('snap-publish.js'); await window._spRun(null, { same: (a, b) => canon(a) === canon(b) });
const SP = window._SP;
if (SP.same){ out(`Store snapshot: no changes since the last run (${Object.keys(window._SN.s).length} series), so nothing was uploaded.`); }
else if (SP.url && !SP.err.length){
  const cfgPath = ROOT + 'config.json', cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const oldAl = Object.keys(window._SN.al || {}).length, newAl = Object.keys(window._NEWSNAP.al || {}).length;
  cfg.snap = SP.url; fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
  out(`Store snapshot: ${SP.series} series, ${newAl} aliases (was ${oldAl}). New file ${SP.url.split('/').pop()}`);
} else { failed = true; out('Store snapshot NOT updated:', JSON.stringify(SP.err)); }
// 1b) Shopkeeper record (Megan, Nov 25 2026): every volume ever in stock, for her owner-only card in the app. Seeds once from
// tools/data/ever-stocked-ids.txt, then adds whatever the snapshot shows in stock. Separate from her collector shelf (no XP).
try { load('shop-record.js'); const p = ROOT + 'shop-record.json'; const old = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  const rec = old ? JSON.parse(old) : null; let seed = null;
  if (!rec || !rec.seeded){ try { seed = fs.readFileSync(ROOT + 'tools/data/ever-stocked-ids.txt', 'utf8').split(/\s+/).filter(Boolean); } catch(e){} }
  const R = await window._srRun(rec, seed); const SR = window._SR || {}; const txt = JSON.stringify(R) + '\n';
  if (txt !== old) fs.writeFileSync(p, txt);
  out(`Shopkeeper record: ${R.n} volumes in ${Object.keys(R.s).length} series (+${SR.added || 0} this run${seed ? `, seeded ${SR.seeded}, ${SR.seedMissed} listings without a series/volume` : ''}).`); }
catch (e){ out('Shopkeeper record failed:', String(e).slice(0, 300)); }
// 2) Want List counts
try { load('wantlist-build.js'); await window._wlRun(); const W = window._WL; out(`Want List: ${W.wishers} wishers, ${W.rows} rows in ${W.parts} parts.${W.err.length ? ' Errors: ' + JSON.stringify(W.err).slice(0, 300) : ''}`); if (W.err.length && !W.rows) failed = true; }
catch (e){ failed = true; out('Want List failed:', String(e).slice(0, 300)); }
// 2b) community ISBNs: books customers added by hand with an ISBN, so other customers' scans recognize them
try { const IB = window._WLIB; if (IB){ const out2 = {}; for (const [isbn, m] of [...IB].sort((a, b) => a[0].localeCompare(b[0]))){ const best = [...m].sort((a, b) => b[1].size - a[1].size)[0]; const [n, v] = best[0].split(/\|(?=\d+$)/); out2[isbn] = [n, +v, best[1].size]; }
    try { const seed = JSON.parse(fs.readFileSync(ROOT + 'isbn-seed.json', 'utf8')); for (const k of Object.keys(seed)) if (!out2[k]) out2[k] = seed[k]; } catch (e){} /* shop-added ISBNs (foreign editions etc.) */
    const path = ROOT + 'isbn-community.json', txt = JSON.stringify(out2) + '\n'; const old = fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : '';
    if (txt !== old){ fs.writeFileSync(path, txt); out(`Community ISBNs: ${Object.keys(out2).length} books (updated).`); } else out(`Community ISBNs: ${Object.keys(out2).length} books (no change).`); } }
catch (e){ out('Community ISBNs failed:', String(e).slice(0, 300)); }
// 3) customer spice & gentle-read ratings: fill or override a listing's rating when 3+ customers agree
try { load('crowd-ratings.js'); const C = await window._crRun(); out(`Customer ratings: ${C.voters} customers rated, ${C.series} series with 3+ agreeing, ${C.set} listings updated (${C.conflicts.length} series had a shop rating changed).${C.err.length ? ' Errors: ' + JSON.stringify(C.err).slice(0, 300) : ''}`); }
catch (e){ out('Customer ratings failed:', String(e).slice(0, 300)); }
// 4) one-list wishlist: rebuild the alert index the worker uses for back-in-stock and price-drop emails
try { load('wl-index.js'); const W = await window._wiRun(); out(`Wishlist index: ${W.customers} customers, ${W.items} items, ${W.keys} books, ${W.parts} parts.${W.err.length ? ' Errors: ' + W.err.join(' | ') : ''}`); }
catch (e){ out('Wishlist index failed:', String(e).slice(0, 300)); }
// 5) shelf backups: a rolling week of copies of every app shelf on the customer (namespace mme_bak), so a bad save can be undone.
// Never fails the run: the app does not depend on it.
try { load('shelf-backup.js'); const B = await window._sbRun(); out(`Shelf backups: ${B.shelves} shelves, ${B.copied} copied today (${B.parts} parts), ${B.skipped} already current, ${B.purged} removed after a data delete, ${B.expired} copies over a week old removed, ${B.renewed} shelves given a new copy first.${B.err.length ? ' Errors: ' + B.err.join(' | ') : ''}`); }
catch (e){ out('Shelf backups failed:', String(e).slice(0, 300)); }
// 6) app error report: adds up the errors noted on readers' devices into shop metafield mme_app.app_errors (Packing Desk > Stats). Never fails the run.
try { load('app-errors.js'); const E = await window._aeRun(); out(`App errors (last 14 days): ${E.distinct} different, ${E.readers} readers affected.${E.top.length ? ' Top: ' + E.top.join(' | ') : ''}${E.err.length ? ' Errors: ' + E.err.join(' | ') : ''}`); }
catch (e){ out('App error report failed:', String(e).slice(0, 300)); }
// 7) weekly alert: missing volumes that came in (tools/gap-alerts.js). Notes arrivals every run; on Saturdays queues one phone notification per reader. Switch: config.json "gaps". Never fails the run. Counts only in the log.
try { if (window._NEWSNAP && !SP.err.length){ load('push-queue.js'); load('gap-alerts.js'); const G = await window._gaRun({ html: fs.readFileSync(ROOT + 'index.html', 'utf8'), snap: window._NEWSNAP, who: JSON.parse(fs.readFileSync(ROOT + 'config.json', 'utf8')).gaps });
    out(`Missing-volume alerts: ${G.st}. ${G.inStock} books in stock, ${G.came} came in this run, ${G.waiting} since the last alert.${G.st === 'weekly alert' ? ` ${G.checked} shelves checked, ${G.off} switched off, ${G.queued} queued.` : ''}${G.err.length ? ' Errors: ' + [...new Set(G.err)].join(' | ').slice(0, 300) : ''}`); } }
catch (e){ out('Missing-volume alerts failed:', String(e).slice(0, 300)); }
process.exit(failed ? 1 : 0);
