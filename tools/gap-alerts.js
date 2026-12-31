// Weekly alert: volumes missing from someone's series that came into stock (Megan, Dec 30 2026).
// Run by tools/nightly.mjs (every 2 hours) with window._api and window._pqAdd (tools/push-queue.js) defined, then
//   _gaRun({ html: <index.html>, snap: <the store snapshot just built>, who: <config.json "gaps">, now })
// Every run: notes which listings came into stock since the last run, in the shop metafield mme_app.gap_state
//   { v:1, seen: <gzip+base64 of the in-stock product ids>, arr: {<product id>: when it came in}, sent: '<day of the last weekly alert>' }.
//   The very first run only fills in "seen", so nobody hears about books that were already there.
// Saturdays from 8 AM Eastern: works out, for every app shelf, which of the week's arrivals that reader is missing, and queues ONE phone notification each
//   (kind 'gaps'), going out from 11 AM a few at a time. The friends worker sends it only to people who have notifications on and this kind not switched off.
// What counts as missing is the app's own code: the functions are read out of index.html, so an alert never disagrees with Finds.
// Left out: series under "Not collecting the rest", volumes taken off with the cross (both saved as hid in the shelf), wishlisted volumes (those get their own alert at once), series they don't own
//   a book of, series that are entirely on their sell list, anything in their last orders, other-language editions, and everyone who switched the alert off (gapn in the shelf).
// Family shelves (mme.kid*) are never read. No emails, ever. Titles rated Mature aren't named on the phone's screen, only counted.
// Switch: config.json "gaps": "all" = everyone; a list of customer ids = only those; missing or "off" = nobody (arrivals are still noted).
// The log line holds counts only: this repository's logs are public.
window._gaLogic = (html, snap) => { const L = html.split('\n');
  const grab = st => { const i = L.map((l, n) => l.startsWith(st) ? n : -1).filter(n => n >= 0); if (i.length !== 1) throw new Error('index.html changed: ' + st); let j = i[0] + 1; while (j < L.length && /^(  |\t)/.test(L[j])) j++; if (L[j] === '}' || L[j] === '};') j++; return L.slice(i[0], j).join('\n'); };
  const src = ['const handleize = ', 'function langOf(', 'function langFromName(', 'function isLN(', 'function ints(', 'function info(', 'function edCount(', 'const ED_KNOWN = ', 'function edKnown(', 'function edStop(', 'function edRange(', 'function edRaw(', 'function edCov(', 'const normName = ', 'const snapKey = ', 'function baseName(', 'const CDN = ', 'function snapImg(', 'function snapEntry(', 'const AL0 = ', 'const WB53 = ', 'let WB = ', 'const wbFile = ', 'const wbCover = ', 'function wbKey(', 'function wrongBooks(', 'function snapItems('].map(grab).join('\n');
  return new Function('SNAP', src + `
let shelf = { series: {} }; const live = new Map(), snapNorm = new Map(), soonOf = () => 0; /* only for info().complete, which isn't used here */
SNAP = Object.assign({}, SNAP, { s: Object.assign({}, SNAP.s), al: Object.assign({}, SNAP.al) }); wrongBooks(SNAP); /* on a copy: the same name fixes the app makes */
Object.entries(SNAP.s).forEach(([k, e]) => { const n = normName(e.n) + (e.ln ? '|ln' : ''); if (!snapNorm.has(n)) snapNorm.set(n, k); });
/* body = a saved shelf; fresh = Set of product ids; returns [{ p: id, n: series, v: volume, gap, mature }] */
return function missing(body, fresh){ shelf = { series: body.series || {} }; live.clear(); const hid = body.hid || {}, nf = hid.nf || {}, hm = hid.hm || {}, out = [], got = new Set();
  Object.keys(shelf.series).forEach(k => { const s = shelf.series[k]; if (!s || !s.n || !Array.isArray(s.v) || nf[k] || langOf(k)) return; const own = ints(s); if (!own.length && !edCount(s)) return;
    if (own.length && own.every(v => (s.sell || []).includes(v))) return; const hit = snapEntry(k); if (!hit) return; const e = hit[1], L = (e.i || []).filter(x => x[2] > 0 && x[6] && fresh.has(String(x[6]))); if (!L.length) return;
    live.set(k, { items: snapItems(e), total: e.t || 0 }); const i = info(k), want = new Set((s.want || []).map(Number)), no = new Set((hm[k] || []).map(Number));
    L.forEach(x => { const id = hit[0] + '|' + x[0]; if (i.set.has(x[0]) || want.has(x[0]) || no.has(x[0]) || got.has(id)) return; got.add(id); out.push({ p: String(x[6]), n: e.n + (e.ln ? ' (Light Novel)' : ''), v: x[0], gap: x[0] < i.max, mature: /mature|18/i.test((e.m || {}).age || '') }); }); });
  return out; };`)(snap); };
window._gaText = M => { M = M.slice().sort((a, b) => b.gap - a.gap || a.n.localeCompare(b.n) || a.v - b.v); const n = M.length, S = new Map(); M.filter(x => !x.mature).forEach(x => S.set(x.n, (S.get(x.n) || []).concat(x.v)));
  const say = []; let used = 0; for (const [s, v] of S){ if (say.length === 3) break; const t = (s.length > 40 ? s.slice(0, 38).trim() + '…' : s) + ' ' + v.slice(0, 4).join(', '); say.push(t); used += Math.min(4, v.length); } const rest = n - used;
  const t = n === 1 ? '🧩 A volume you’re missing came in' : `🧩 ${n} volumes you’re missing came in`;
  const b = !say.length ? 'Tap to see ' + (n === 1 ? 'it' : 'them') + ' in the app.' : say.join(' · ') + (rest ? ` and ${rest} more` : '') + '. Tap to see ' + (n === 1 ? 'it.' : 'them.');
  return { t, b, u: '/#gaps=' + M.slice(0, 40).map(x => x.p).join(',') }; };
window._gaRun = async o => { const R = window._GA = { inStock: 0, came: 0, waiting: 0, checked: 0, off: 0, queued: 0, st: '', err: [] }, now = o.now || Date.now(), day = 864e5;
  const gz = async s => { const b = new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(t); };
  const un = async b => new Response(new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const shop = (await _api('{shop{id metafield(namespace:"mme_app",key:"gap_state"){value}}}')).data.shop; let S = null; try { S = JSON.parse(shop.metafield.value); } catch (e) {}
  const keep = async () => { const w = await _api('mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{message}}}', { m: [{ ownerId: shop.id, namespace: 'mme_app', key: 'gap_state', type: 'json', value: JSON.stringify(S) }] }); const er = w.data.metafieldsSet.userErrors; if (er && er.length) throw new Error('state: ' + er[0].message); };
  const stock = new Set(); Object.values(o.snap.s).forEach(e => (e.i || []).forEach(x => { if (x[2] > 0 && x[6]) stock.add(String(x[6])); })); R.inStock = stock.size;
  if (!S || !S.seen){ if (!stock.size) return R; S = { v: 1, seen: await gz([...stock].join(',')), arr: {}, sent: '' }; await keep(); R.st = 'first run'; return R; }
  const seen = new Set((await un(S.seen)).split(',')); if (stock.size < seen.size * 0.6){ R.st = 'far fewer books in stock than last time, so nothing was noted'; return R; } /* a store list that came back incomplete */
  const was = JSON.stringify(S.arr || {}); S.arr = S.arr || {}; stock.forEach(p => { if (!seen.has(p)){ S.arr[p] = now; R.came++; } }); Object.keys(S.arr).forEach(p => { if (now - S.arr[p] > 8 * day) delete S.arr[p]; }); R.waiting = Object.keys(S.arr).length;
  const moved = R.came || stock.size !== seen.size || [...seen].some(p => !stock.has(p)); if (moved) S.seen = await gz([...stock].join(','));
  const P = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value])), today = `${P.year}-${P.month}-${P.day}`, on = o.who === 'all' || (Array.isArray(o.who) && o.who.length);
  if (P.weekday !== 'Sat' || +P.hour < 8 || +P.hour >= 18 || S.sent === today || !on){ if (moved || was !== JSON.stringify(S.arr)) await keep(); R.st = on ? 'noted' : 'noted, alerts are off'; return R; }
  const fresh = new Set(Object.keys(S.arr).filter(p => stock.has(p))); S.sent = today; S.arr = {}; await keep(); /* saved before anything is queued: if this run breaks, nobody gets it twice */
  if (!fresh.size){ R.st = 'nothing came in this week'; return R; }
  const missing = window._gaLogic(o.html, o.snap), out = []; let a = null, bad = 0; const MF = [...Array(8).keys()].map(i => `m${i}:metafield(namespace:"mme",key:"shelf${i}"){value}`).join(' ');
  do { const r = await _api(`query($a:String){customers(first:100,after:$a){pageInfo{hasNextPage endCursor} nodes{id ${MF}}}}`, { a }); if (!r.data){ if (++bad > 10) throw new Error('customers query kept failing'); await new Promise(z => setTimeout(z, 3000)); continue; }
    for (const c of r.data.customers.nodes){ const cid = c.id.split('/').pop(); if (!c.m0 || !c.m0.value || (o.who !== 'all' && !o.who.map(String).includes(cid))) continue; let b = ''; for (let i = 0; i < 8; i++){ const m = c['m' + i]; let v = null; try { v = m && JSON.parse(m.value); } catch (e) {} if (!v) break; b += v; } if (!b) continue;
      let body = null; try { body = JSON.parse(await un(b)); } catch (e) { R.err.push('a shelf could not be read'); continue; } R.checked++; if (body.gapn && body.gapn.off){ R.off++; continue; }
      try { const M = missing(body, fresh); if (M.length) out.push({ id: c.id, cid, M }); } catch (e) { R.err.push(String(e && e.message || e).slice(0, 120)); } }
    a = r.data.customers.pageInfo.hasNextPage ? r.data.customers.pageInfo.endCursor : null; } while (a);
  const items = []; for (const x of out){ try { const r = await _api('query($id:ID!){customer(id:$id){orders(first:10,sortKey:CREATED_AT,reverse:true){nodes{lineItems(first:50){nodes{product{id}}}}}}}', { id: x.id }), got = new Set(r.data.customer.orders.nodes.flatMap(n => n.lineItems.nodes).map(l => l.product && l.product.id.split('/').pop())); x.M = x.M.filter(m => !got.has(m.p)); } catch (e) { if (!R.err.includes('orders not checked')) R.err.push('orders not checked'); }
    if (x.M.length) items.push(Object.assign({ cid: x.cid, k: 'gaps' }, window._gaText(x.M))); }
  if (items.length > 250){ R.err.push(`${items.length - 250} readers left out: the queue holds 300`); items.length = 250; }
  const t0 = Math.max(now + 10 * 6e4, now + ((11 - +P.hour) * 60 - +P.minute) * 6e4); items.forEach((it, i) => { it.s = new Date(t0 + Math.floor(i / 10) * 10 * 6e4).toISOString(); }); /* 11 AM, ten every ten minutes: the worker sends in small rounds */
  if (items.length){ const q = await window._pqAdd(items); R.queued = q.added; R.err.push(...q.err); } R.st = 'weekly alert'; return R; };
