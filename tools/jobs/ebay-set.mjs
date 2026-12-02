// Sets hand-checked prices (from eBay sold and asking prices) on 0-stock placeholder listings: tools/data/ebay-set.json = { "<exact title>": price }.
// Lowers only. Under $100: a draft goes live and the RECHECKPRICES tag comes off. $100 and up: price set, status and tag left for Megan.
export default async ({ api, out, save, ROOT, fs }) => {
  const S = JSON.parse(fs.readFileSync(ROOT + 'tools/data/ebay-set.json', 'utf8')); const res = { set: 0, live: 0, skip: [], err: [], rows: [] };
  for (const [t, val] of Object.entries(S)){ const price = typeof val === 'number' ? val : val.p, force = typeof val !== 'number' && val.set; /* { p, set: true } = Megan approved this exact price: set it up or down and make it live */ try {
    const r = await api(`query($q:String!){products(first:5,query:$q){nodes{id title status totalInventory variants(first:1){nodes{id price}}}}}`, { q: 'title:"' + t.replace(/"/g, '') + '"' }); const p = r.data.products.nodes.find(x => x.title === t);
    if (!p){ res.skip.push(t + ': not found'); continue; } if (p.totalInventory > 0){ res.skip.push(t + ': in stock'); continue; } const v = p.variants.nodes[0], cur = +v.price;
    if (price < cur || (force && price !== cur)){ const u = await api(`mutation($pid:ID!,$v:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$pid,variants:$v){userErrors{message}}}`, { pid: p.id, v: [{ id: v.id, price: price.toFixed(2) }] }); if (u.data.productVariantsBulkUpdate.userErrors.length) throw new Error(u.data.productVariantsBulkUpdate.userErrors[0].message); res.set++; }
    const fin = force ? price : Math.min(price, cur); if (fin < 100 || force){ if (p.status === 'DRAFT'){ await api(`mutation($p:ProductUpdateInput!){productUpdate(product:$p){userErrors{message}}}`, { p: { id: p.id, status: 'ACTIVE' } }); res.live++; } await api(`mutation($id:ID!){tagsRemove(id:$id,tags:["RECHECKPRICES"]){userErrors{message}}}`, { id: p.id }); }
    res.rows.push([t, cur, fin, p.status]); } catch (e) { res.err.push(t + ': ' + e.message); } }
  save('ebay-set.json', res); out(`eBay-checked prices: ${res.set} lowered, ${res.live} drafts made live, skipped ${res.skip.length}, errors ${res.err.length}. ${res.skip.concat(res.err).slice(0, 4).join(' | ')}`);
};
