// Re-prices the 0-stock placeholder listings tagged RECHECKPRICES (their first price came from Amazon's lowest offer, often a bot price)
// from eBay results (Megan, Dec 2 2026: "check eBay for prices too"). Reads ebay-prices.json on the "reports" branch:
//   { "<listing title>": { s: [[ebay title, sold price], ...], a: [[ebay title, asking price], ...] } }   (US, Books, matched on name + volume)
// Estimate: median sold price x 0.9 with 2+ sales; with one sale, the middle of that sale and the lowest asking price x 0.8; with no sales but
// 2+ listings, the lowest asking price x 0.8. Prices only go down. Under $100 a draft goes live and the tag comes off; $100+ stays for Megan.
// tools/data/ebay-reprice.json = { "dry": true|false, "extra": ["title", ...] } (extra = listings without the tag to include).
export default async ({ api, out, save, ROOT, fs }) => {
  const run = JSON.parse(fs.readFileSync(ROOT + 'tools/data/ebay-reprice.json', 'utf8'));
  const E = await (await fetch('https://raw.githubusercontent.com/themagesemporium/manga-shelf/reports/ebay-prices.json?' + Date.now())).json();
  const L = []; let after = null;
  do { const r = await api(`query($a:String){products(first:100,after:$a,query:"tag:RECHECKPRICES"){pageInfo{hasNextPage endCursor} nodes{id title status totalInventory tags variants(first:1){nodes{id price}}}}}`, { a: after }); L.push(...r.data.products.nodes); after = r.data.products.pageInfo.hasNextPage ? r.data.products.pageInfo.endCursor : null; } while (after);
  for (const t of run.extra || []){ const r = await api(`query($q:String!){products(first:3,query:$q){nodes{id title status totalInventory tags variants(first:1){nodes{id price}}}}}`, { q: 'title:"' + t.replace(/"/g, '') + '"' }); const n = r.data.products.nodes.find(x => x.title === t); if (n && !L.some(x => x.id === n.id)) L.push(n); }
  const med = a => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
  const rows = []; const res = { dry: !!run.dry, listings: L.length, lowered: 0, live: 0, kept: 0, nodata: 0, over100: 0, err: [], rows };
  for (const p of L){ const e = E[p.title]; const v = p.variants.nodes[0]; const cur = +v.price; if (p.totalInventory > 0){ rows.push([p.title, cur, null, 'in stock, left alone']); continue; }
    const s = e && e.s ? e.s.map(x => x[1]) : [], a = e && e.a ? e.a.map(x => x[1]) : []; let est = null, why = '';
    if (s.length >= 2){ est = med(s) * 0.9; why = s.length + ' sold, median $' + med(s).toFixed(2); }
    else if (s.length === 1 && a.length){ est = (s[0] * 0.9 + Math.min(...a) * 0.8) / 2; why = '1 sold $' + s[0] + ', lowest asking $' + Math.min(...a); }
    else if (s.length === 1){ est = s[0] * 0.9; why = '1 sold $' + s[0]; }
    else if (a.length >= 2){ est = Math.min(...a) * 0.8; why = a.length + ' for sale, lowest $' + Math.min(...a); }
    else if (a.length === 1){ why = 'only 1 for sale ($' + a[0] + '), no sales'; }
    if (est == null){ res.nodata++; rows.push([p.title, cur, null, why || 'nothing on eBay']); continue; }
    const np = Math.max(6.99, Math.round(est) - 0.01); const draft = p.status === 'DRAFT';
    if (np >= cur && !(draft && cur < 100)){ res.kept++; rows.push([p.title, cur, cur, 'eBay agrees or is higher: ' + why]); if (!run.dry && cur < 100) await api(`mutation($id:ID!){tagsRemove(id:$id,tags:["RECHECKPRICES"]){userErrors{message}}}`, { id: p.id }); continue; }
    const price = Math.min(np, cur); rows.push([p.title, cur, price, why + (price >= 100 ? ' (still $100+, your call)' : draft ? ' (was a draft, now live)' : '')]);
    if (price >= 100) res.over100++; if (price < cur) res.lowered++;
    if (run.dry) continue;
    try { if (price < cur){ const r = await api(`mutation($pid:ID!,$v:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$pid,variants:$v){userErrors{message}}}`, { pid: p.id, v: [{ id: v.id, price: price.toFixed(2) }] }); if (r.data.productVariantsBulkUpdate.userErrors.length) throw new Error(r.data.productVariantsBulkUpdate.userErrors[0].message); }
      if (price < 100){ if (draft){ await api(`mutation($p:ProductUpdateInput!){productUpdate(product:$p){userErrors{message}}}`, { p: { id: p.id, status: 'ACTIVE' } }); res.live++; } await api(`mutation($id:ID!){tagsRemove(id:$id,tags:["RECHECKPRICES"]){userErrors{message}}}`, { id: p.id }); }
    } catch (x) { res.err.push(p.title + ': ' + x.message); } }
  save('ebay-reprice.json', res); out(`eBay price check${res.dry ? ' (dry run)' : ''}: ${res.listings} listings, ${res.lowered} lowered, ${res.live} drafts made live, ${res.kept} kept, ${res.nodata} with no eBay data, ${res.over100} still $100+. Errors ${res.err.length}. ${res.err.slice(0, 3).join(' | ')}`);
};
