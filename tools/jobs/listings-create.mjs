// Creates 0-stock placeholder listings for books on customers' app shelves that the shop doesn't list (Megan, Dec 2 2026).
// Same tools the admin-tab process uses (tools/newseries-create.js for series the shop has never listed, tools/backfill-create.js for
// missing volumes of series it has), driven from files on the "reports" branch:
//   nj.json       [[idx, typedName, isLN, [customer vols]], ...]          the unmatched names that were looked up
//   gaps.json     { volGaps: [[snapKey, name, ln, [vols], users], ...] }   backfill idx = 10000 + position
//   ns-rows.json  { rows: [[idx, vol, isbn13, year, low, coverId, future, amazonTitle, author, publisher, age, cats, pages], ...], runs: { idx: highestVolume } }
// tools/data/listings-run.json = { "from": 0, "to": 40, "dry": false } picks a slice of the rows (new-series rows first, then backfill).
// Anything that would price at $100 or more, or looks like a robot price, is held and reported instead of created.
export default async ({ api, load, out, save, ROOT, fs }) => {
  const RAW = 'https://raw.githubusercontent.com/themagesemporium/manga-shelf/reports/'; const get = async f => (await fetch(RAW + f + '?' + Date.now())).json();
  const run = JSON.parse(fs.readFileSync(ROOT + 'tools/data/listings-run.json', 'utf8'));
  const NJ = await get('nj.json'), G = await get('gaps.json'), NS = await get('ns-rows.json');
  const rowsNew = NS.rows.filter(r => r[0] < 10000).sort((a, b) => a[0] - b[0] || a[1] - b[1]), rowsBf = NS.rows.filter(r => r[0] >= 10000).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const HOLD = new Set(run.hold || []), ONLY = run.only ? new Set(run.only) : null, REMAP = run.remap || {}; /* remap: { idx: 'Series name' } sends a typed name's rows down the back-fill path of a series the shop already has */
  const all = rowsNew.concat(rowsBf).filter(r => ONLY ? ONLY.has(r[0] + ':' + r[1]) : !HOLD.has(r[0] + ':' + r[1])).slice(run.from || 0, run.to == null ? undefined : run.to); const res = { slice: [run.from || 0, run.to], dry: !!run.dry, rows: all.length, held: [], created: [], alias: [], newAlias: [], skip: [], err: [], nocover: [] };
  const PRICE = run.price || {}; /* price: { 'idx:vol': 12.99 } sets a checked price (eBay sold prices, Dec 2) and skips the bot-price hold */ all.forEach(r => { const p = PRICE[r[0] + ':' + r[1]]; if (p) r[4] = (p + 0.01) / 0.8; });
  const price = low => low > 0 ? Math.max(6.99, Math.round(low * 0.8) - 0.01) : 12.99;
  // ---- series the shop has never listed
  const mine = all.filter(r => r[0] < 10000 && !REMAP[r[0]]); const keepN = mine.filter(r => { const p = price(r[4]); if (p >= 100){ res.held.push([NJ[r[0]][1], r[1], p, 'over $100']); return false; } return true; });
  if (keepN.length){ const idxs = [...new Set(keepN.map(r => r[0]))]; const jobs = idxs.map(i => { const j = NJ[i]; const mx = Math.max(NS.runs[i] || 0, ...(j[3] || [0]), ...keepN.filter(r => r[0] === i).map(r => r[1])); const cv = keepN.filter(r => r[0] === i).map(r => r[1]);
      /* one book and nothing else known: a one-shot (job[3] of length 1); otherwise the full run 1..max so series_volumes is right */ return [i, j[1], j[2] || (run.ln || []).includes(i) ? 1 : 0, mx <= 1 && cv.length === 1 && cv[0] === 1 ? [1] : Array.from({ length: mx }, (_, k) => k + 1)]; });
    if (run.dry){ res.created.push(...keepN.map(r => ['DRY', NJ[r[0]][1] + ' ' + r[1], price(r[4])])); }
    else { load('newseries-create.js'); await window._ncCreate(jobs, keepN); const NC = window._NC2; try { await window._ncCovers(); } catch (e) { res.err.push('covers ' + e); }
      res.created.push(...NC.ok); res.alias.push(...NC.alias); res.newAlias.push(...(NC.newAlias || [])); res.skip.push(...NC.skip); res.err.push(...NC.err); res.nocover.push(...(NC.nocover || [])); } }
  // ---- missing volumes of series the shop has
  const bf = all.filter(r => r[0] >= 10000 || REMAP[r[0]]);
  if (bf.length){ const cfg = JSON.parse(fs.readFileSync(ROOT + 'config.json', 'utf8')); const SN = window._NEWSNAP = await (await fetch(cfg.snap)).json(); const HB = window._HB = [];
    G.volGaps.forEach(([k, name, ln, vols], i) => { const e = SN.s[k]; const rows = (e && e.i || []).filter(r => r[6]); if (!rows.length) return; const tpl = rows.find(r => r[2] > 0) || rows[0]; HB.push([k, e.n, ln ? 1 : 0, rows.length, Math.max(e.t || 0, ...rows.map(r => r[0]), ...vols), vols, rows.filter(r => r[2] > 0).length, tpl[6], 10000 + i]); });
    const _nn = x => String(x || '').toLowerCase().replace(/\((manga|english|paperback|light novel)\)/g, ' ').replace(/^(the|a|an)\s+/, '').replace(/[’']/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
    Object.entries(REMAP).forEach(([i, name]) => { const k = Object.keys(SN.s).find(k => _nn(SN.s[k].n) === _nn(name) && !SN.s[k].ln); const e = k && SN.s[k]; const rows = (e && e.i || []).filter(r => r[6]); if (!rows.length){ res.skip.push('remap: no series ' + name); return; } const vols = bf.filter(r => r[0] === +i).map(r => r[1]); const tpl = rows.find(r => r[2] > 0) || rows[0]; HB.push([k, e.n, 0, rows.length, Math.max(e.t || 0, ...rows.map(r => r[0]), ...vols), vols, rows.filter(r => r[2] > 0).length, tpl[6], +i]); });
    load('backfill-create.js'); const have = bf.filter(r => HB.some(h => h[8] === r[0])); res.skip.push(...bf.filter(r => !have.includes(r)).map(r => 'no template ' + r[0] + ' ' + r[1]));
    const B = window._prep(have.map(r => r.slice(0, 8)), () => false); B.forEach(r => { const h = HB.find(x => x[1] === r[8]); const p = h && PRICE[h[8] + ':' + r[1]]; if (p){ r[6] = p; r[7] = ''; } }); const go = B.filter(r => { if (r[6] >= 100 || /robot/.test(r[7])){ res.held.push([r[8], r[1], r[6], r[7] || 'over $100']); return false; } return true; });
    if (run.dry) res.created.push(...go.map(r => ['DRY', r[8] + ' ' + r[1], r[6], r[7]]));
    else if (go.length){ await window._create(go); const BJ = window._BJ; res.created.push(...BJ.ok.map(o => [o[3], o[0] + ' Vol ' + o[1], o[2]])); res.skip.push(...BJ.skip.map(s => 'exists ' + s)); res.err.push(...BJ.err); res.nocover.push(...(BJ.bad || [])); } }
  save('listings-created-' + (run.from || 0) + '.json', res);
  out(`Listings: ${res.rows} rows in this slice${res.dry ? ' (dry run)' : ''}. Created ${res.created.length}, held ${res.held.length}, skipped ${res.skip.length}, aliases ${res.alias.length + res.newAlias.length}, no cover ${res.nocover.length}, errors ${res.err.length}. ${res.err.slice(0, 4).join(' | ')}`);
};
