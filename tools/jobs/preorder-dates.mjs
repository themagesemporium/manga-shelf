// Moves pre-orders whose publisher delayed them to the new release date (Megan, Dec 31 2026: "Yes, fix the dates").
// tools/data/preorder-dates.json: { "part": "a", "write": true|false, "dates": { productId: "YYYY-MM-DD" } }
// Changes the release date field, the date in the pre-order note and search text, and the preorder-YYYY-MM tag (and the year field when it held the old year).
// Name, price, stock, selling policy, web address and status are never sent. Old values are saved first; every listing is read back; stops on a mismatch.
import { F } from './preorder-off.mjs';
const Q = F + ` yr:metafield(namespace:"custom",key:"original_publication_year"){value}`;
const M = 'January February March April May June July August September October November December'.split(' ');
const say = d => { const [y, m, n] = d.split('-').map(Number); return `${M[m - 1]} ${n}, ${y}`; };
export default async ({ api, out, save, ROOT, fs }) => {
  const C = JSON.parse(fs.readFileSync(ROOT + 'tools/data/preorder-dates.json', 'utf8')), ids = Object.keys(C.dates).map(i => 'gid://shopify/Product/' + i);
  const nodes = async i => (await api(`query($i:[ID!]!){nodes(ids:$i){...on Product{${Q}}}}`, { i })).data.nodes.filter(Boolean);
  const before = await nodes(ids), done = [], finish = m => { save(`dates-done-${C.part}.json`, { at: new Date().toISOString(), msg: m, done }); out(m); };
  save(`dates-before-${C.part}.json`, before); if (before.length !== ids.length) { finish('STOPPED: a listing is missing'); process.exitCode = 1; return; }
  const plans = before.map(p => {
    const d = C.dates[p.legacyResourceId], o = p.rd.value, old = say(o), nw = say(d), NOTE = `<strong>Pre-order: releases ${old}.</strong>`, SD = `, releasing ${old}. New from`, tag = 'preorder-' + o.slice(0, 7);
    const ok = p.status === 'ACTIVE' && p.tags.includes('pre-order') && p.tags.includes(tag) && p.descriptionHtml.split(NOTE).length === 2 && p.seo.description.split(SD).length === 2 && d > o;
    return { p, ok, d, w: { descriptionHtml: p.descriptionHtml.replace(NOTE, `<strong>Pre-order: releases ${nw}.</strong>`), tags: p.tags.map(t => t === tag ? 'preorder-' + d.slice(0, 7) : t), seo: { title: p.seo.title, description: p.seo.description.replace(SD, `, releasing ${nw}. New from`) } },
      mf: [{ ownerId: p.id, namespace: 'custom', key: 'release_date', type: 'date', value: d }, ...(p.yr && p.yr.value === o.slice(0, 4) && d.slice(0, 4) !== o.slice(0, 4) ? [{ ownerId: p.id, namespace: 'custom', key: 'original_publication_year', type: 'number_integer', value: d.slice(0, 4) }] : [])], old };
  });
  const no = plans.filter(x => !x.ok); if (no.length){ finish('STOPPED, not as expected: ' + no.map(x => x.p.title).join(' / ')); process.exitCode = 1; return; }
  if (!C.write){ save('dates-plan.json', plans.map(x => ({ t: x.p.title, from: x.p.rd.value, to: x.d, yr: x.p.yr && x.p.yr.value, w: x.w, mf: x.mf }))); finish(`Dry run: ${plans.length} ready.`); return; }
  for (const x of plans){
    const r = await api(`mutation($p:ProductUpdateInput!,$m:[MetafieldsSetInput!]!){a:productUpdate(product:$p){userErrors{field message}} b:metafieldsSet(metafields:$m){userErrors{field message}}}`, { p: { id: x.p.id, ...x.w }, m: x.mf });
    const e = [...r.data.a.userErrors, ...r.data.b.userErrors], [q] = await nodes([x.p.id]), v = q.variants.nodes[0], u = x.p.variants.nodes[0], b = [];
    if (e.length) b.push(JSON.stringify(e)); if (q.rd.value !== x.d) b.push('date'); if (JSON.stringify(q).includes(x.old)) b.push('old date still shows'); if (q.seo.description !== x.w.seo.description || (q.seo.title || '') !== (x.p.seo.title || '')) b.push('search text');
    if (q.descriptionHtml !== x.w.descriptionHtml) b.push('description'); if ([...q.tags].sort().join() !== [...x.w.tags].sort().join()) b.push('tags'); if (q.title !== x.p.title || q.handle !== x.p.handle || q.status !== x.p.status) b.push('name'); if (v.price !== u.price || v.inventoryQuantity !== u.inventoryQuantity || v.inventoryPolicy !== u.inventoryPolicy) b.push('PRICE/STOCK');
    if (b.length){ finish(`STOPPED at ${x.p.title}: ${b.join(', ')} (${done.length} right before it)`); process.exitCode = 1; return; }
    done.push({ id: x.p.legacyResourceId, t: x.p.title, from: x.p.rd.value, to: x.d });
  }
  finish(`Moved and read back ${done.length} of ${ids.length}.`);
};
