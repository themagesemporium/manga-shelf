/* Exact-copy photos (Megan, Dec 23 2026). Loops every 10 minutes (.github/workflows/exact.yml).
   One listing per book, however many copies (no "Copy 2" listings). A listing tagged "exact-copy" has photos of one physical copy
   (image alt text has "exact copy") plus custom.exact_since and custom.exact_stock (the stock last seen with that copy still here).
   The first order after exact_since gets that copy; its number goes in custom.exact_order, which the Packing Desk pick list reads.
   Tag "ebay-acceptable" = that worn copy is listed as Acceptable on eBay; it comes off with the rest, and the nightly eBay check then goes back to Good.
   The website shows the green tag and the condition note only while stock >= exact_stock, so a sale turns them off at once;
   this job then changes the alt text to "example copy", which puts the book back on the Desk's Photos to take list while copies remain. */
import { pathToFileURL } from 'node:url';
const GENERIC = '<p>Condition: ex-library copy. It may have library stickers, stamps, labels or a laminated cover; otherwise a good, readable used copy.</p>';
export async function run(api, log = console.log, zero = {}){ const zeroNow = {};
  const errs = r => (r.errors ? [JSON.stringify(r.errors).slice(0, 200)] : []).concat(Object.values(r.data || {}).flatMap(x => (x && x.userErrors || []).map(e => e.message)));
  const say = []; const P = []; let after = null;
  do { const r = await api('query($a:String){products(first:50,after:$a,query:"tag:exact-copy"){pageInfo{hasNextPage endCursor} nodes{id title totalInventory descriptionHtml since:metafield(namespace:"custom",key:"exact_since"){value} ord:metafield(namespace:"custom",key:"exact_order"){value} stk:metafield(namespace:"custom",key:"exact_stock"){value} media(first:20){nodes{id alt}}}}}', { a: after });
    if (!r.data) throw new Error('products: ' + errs(r).join()); P.push(...r.data.products.nodes); after = r.data.products.pageInfo.hasNextPage ? r.data.products.pageInfo.endCursor : null; } while (after);
  const mut = async (name, q, v) => { const e = errs(await api(q, v)); if (e.length) throw new Error(name + ': ' + e.join('; ')); };
  const demote = async p => { const m = p.media.nodes.filter(x => /exact copy/i.test(x.alt || '')); if (m.length) await mut('photos', 'mutation($f:[FileUpdateInput!]!){fileUpdate(files:$f){userErrors{message}}}', { f: m.map(x => ({ id: x.id, alt: x.alt.replace(/exact copy/ig, 'example copy') })) });
    const d = p.descriptionHtml.replace(/<p>Condition: Ex-library copy with[^<]*<\/p>/, GENERIC); if (d !== p.descriptionHtml) await mut('description', 'mutation($p:ProductUpdateInput!){productUpdate(product:$p){userErrors{message}}}', { p: { id: p.id, descriptionHtml: d } });
    return m.length; };
  const promote = async p => { const m = p.media.nodes.filter(x => /example copy/i.test(x.alt || '')); if (m.length) await mut('photos', 'mutation($f:[FileUpdateInput!]!){fileUpdate(files:$f){userErrors{message}}}', { f: m.map(x => ({ id: x.id, alt: x.alt.replace(/example copy/ig, 'exact copy') })) }); };
  const setStock = (p, n) => mut('stock', 'mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{message}}}', { m: [{ ownerId: p.id, namespace: 'custom', key: 'exact_stock', type: 'number_integer', value: String(n) }] });
  const clear = (p, keys) => mut('clear', 'mutation($m:[MetafieldIdentifierInput!]!){metafieldsDelete(metafields:$m){userErrors{message}}}', { m: keys.map(key => ({ ownerId: p.id, namespace: 'custom', key })) });
  const finish = async p => { await clear(p, ['pull_note', 'condition_note', 'exact_since', 'exact_order', 'exact_stock']); await mut('tag', 'mutation($i:ID!){tagsRemove(id:$i,tags:["exact-copy","ebay-acceptable"]){userErrors{message}}}', { i: p.id }); };
  for (const p of P){ try {
    if (!p.since) continue;
    if (p.ord && p.ord.value){ const r = await api('query($q:String!){orders(first:5,query:$q){nodes{name cancelledAt displayFulfillmentStatus lineItems(first:250){nodes{currentQuantity unfulfilledQuantity product{id}}}}}}', { q: 'name:' + p.ord.value }); if (!r.data) throw new Error('order: ' + errs(r).join());
      const o = r.data.orders.nodes.find(x => x.name === p.ord.value); if (!o) continue; const li = o.lineItems.nodes.filter(l => l.product && l.product.id === p.id);
      if (o.cancelledAt || !li.some(l => l.currentQuantity > 0)){ await clear(p, ['exact_order']); if (p.totalInventory > 0){ await promote(p); await setStock(p, p.totalInventory); } say.push(`${p.title}: ${o.name} was cancelled, the photographed copy is available again`); }
      else if (li.every(l => l.unfulfilledQuantity === 0)){ await finish(p); say.push(`${p.title}: photographed copy shipped with ${o.name}, notes cleared`); }
      continue; }
    const r = await api('query($q:String!){orders(first:20,sortKey:CREATED_AT,query:$q){nodes{name createdAt cancelledAt lineItems(first:250){nodes{currentQuantity product{id}}}}}}', { q: `product_id:${p.id.split('/').pop()} AND created_at:>='${p.since.value}'` }); if (!r.data) throw new Error('orders: ' + errs(r).join());
    const o = r.data.orders.nodes.filter(x => !x.cancelledAt && Date.parse(x.createdAt) >= Date.parse(p.since.value) && x.lineItems.nodes.some(l => l.product && l.product.id === p.id && l.currentQuantity > 0)).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
    if (o){ await mut('claim', 'mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{message}}}', { m: [{ ownerId: p.id, namespace: 'custom', key: 'exact_order', type: 'single_line_text_field', value: o.name }] }); await demote(p); say.push(`${p.title}: photographed copy goes to ${o.name}`); }
    else if (p.totalInventory <= 0 || (p.stk && p.totalInventory < +p.stk.value)){ /* stock fell with no order: con, mystery box or a hand count. A new order can take a moment to show in search, so wait 2 hours. */
      const t0 = zero[p.id] || Date.now(); if (Date.now() - t0 < 2 * 36e5){ zeroNow[p.id] = t0; continue; } await demote(p); await finish(p); say.push(`${p.title}: stock went down with no order (con or mystery box), notes cleared${p.totalInventory > 0 ? ', back on the photo list' : ''}`); }
    else if (!p.stk || +p.stk.value !== p.totalInventory){ await setStock(p, p.totalInventory); if (p.stk) say.push(`${p.title}: ${p.totalInventory} in stock now, photographed copy still first to sell`); }
  } catch (e){ say.push(`FAILED ${p.title}: ${String(e.message || e).slice(0, 200)}`); } }
  log(`${P.length} exact-copy listings checked`); say.forEach(s => log(s)); return { n: P.length, say, zero: zeroNow };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href){
  const SHOP = 'the-mages-emporium.myshopify.com', VER = '2026-10';
  const once = async () => {
  const tj = await (await fetch(`https://${SHOP}/admin/oauth/access_token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: process.env.SHOPIFY_CLIENT_ID, client_secret: process.env.SHOPIFY_CLIENT_SECRET }) })).json().catch(() => ({}));
  if (!tj.access_token){ console.log('Could not get a store token'); throw new Error('no store token'); }
  const api = async (query, variables) => { for (let i = 0; i < 6; i++){ const r = await fetch(`https://${SHOP}/admin/api/${VER}/graphql.json`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': tj.access_token }, body: JSON.stringify({ query, variables }) });
      if (r.status === 429 || r.status >= 500){ await new Promise(z => setTimeout(z, 2000 * (i + 1))); continue; } const j = await r.json(); if (j.errors && JSON.stringify(j.errors).includes('THROTTLED')){ await new Promise(z => setTimeout(z, 3000 * (i + 1))); continue; } return j; } throw new Error('Shopify API kept throttling'); };
  const m0 = await api('{shop{id lg:metafield(namespace:"claude_tmp",key:"exact_log"){value}} currentAppInstallation{accessScopes{handle}}}'); let zero = {}; try { zero = JSON.parse(m0.data.shop.lg.value).zero || {}; } catch (e){}
  const res = await run(api, console.log, zero); const shop = m0.data.shop.id; const have = m0.data.currentAppInstallation.accessScopes.map(x => x.handle); res.missing = ['write_products', 'write_files', 'read_orders'].filter(x => !have.includes(x)); res.allOrders = have.includes('read_all_orders');
  await api('mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{message}}}', { m: [{ ownerId: shop, namespace: 'claude_tmp', key: 'exact_log', type: 'json', value: JSON.stringify({ at: new Date().toISOString(), ...res }) }] });
  return res.say.some(s => s.startsWith('FAILED'));
  };
  const until = Date.now() + (+process.env.LOOP_MINUTES || 0) * 6e4; let bad = 0;
  do { try { bad = (await once()) ? bad + 1 : 0; } catch (e){ bad++; console.log('Check failed: ' + String(e.message || e).slice(0, 200)); } if (bad >= 6) process.exit(1); if (Date.now() + 6e5 > until) break; await new Promise(z => setTimeout(z, 6e5)); } while (true);
  if (bad) process.exit(1);
}
