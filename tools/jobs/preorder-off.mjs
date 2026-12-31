// Takes the pre-order off books that are out (Megan, Dec 31 2026: "If they're no longer pre-orders, fix them.").
// tools/data/preorder-off.json: { "mode": "read" | "write", "tags": ["preorder-2026-11", ...], "today": "YYYY-MM-DD", "leave": [productId, ...], "only": [productId, ...], "part": "a" }
// read:  lists every live listing with tag pre-order and one of those tags, with its settings as they are now (out/preorder-read.json). Changes nothing.
// write: only the ids in "only" (their release was confirmed on the publisher's calendar), never one in "leave" or with a release date after "today":
//        stops selling at 0 stock, takes " - Pre-Order" off the name and search text, removes the pre-order note and the pre-order tags.
//        Price, stock, web address, status and channels are never sent. 10 at a time, each batch read back; stops on a mismatch.
//        Old values are saved first (out/preorder-before-<part>.json), so writing them back undoes it. Catalogue data only.
export const F = `id legacyResourceId title handle status vendor productType tags totalInventory descriptionHtml seo{title description} variants(first:5){nodes{id sku price inventoryPolicy inventoryQuantity}} rd:metafield(namespace:"custom",key:"release_date"){value} au:metafield(namespace:"custom",key:"author"){value} g:metafield(namespace:"custom",key:"genre"){value} ag:metafield(namespace:"custom",key:"age_rating"){value}`;
export const plan = p => {
  const why = [], v = p.variants.nodes, NOTE = /^<p class="preorder-note">[\s\S]*?<\/p>/, st = p.seo.title || '', sd = p.seo.description || '';
  if (!p.title.endsWith(' - Pre-Order')) why.push('name'); if (v.length !== 1) why.push('variants'); if (v[0] && v[0].inventoryQuantity !== 0) why.push('stock');
  if (!NOTE.test(p.descriptionHtml)) why.push('note'); if (!/ Pre-Order( \| The Mage's Emporium)?$/.test(st)) why.push('search title');
  const m = sd.match(/^Pre-order (.+), releasing \w+ \d+, \d{4}\. New from The Mage's Emporium at cover price, free shipping on \$35\+\.$/); if (!m) why.push('search text');
  const i = p.descriptionHtml.match(/<p class="book-intro">[\s\S]*? An? ([^.]+? (?:manga|light novel|novel|manhwa|manhua)) rated /); if (!i || !p.ag) why.push('intro');
  if (why.length) return { skip: why.join(', ') };
  return { title: p.title.slice(0, -' - Pre-Order'.length), tags: p.tags.filter(t => t !== 'pre-order' && !/^preorder-\d{4}-\d\d$/.test(t)), descriptionHtml: p.descriptionHtml.replace(NOTE, '').trim(),
    seo: { title: st.replace(/ Pre-Order(?=( \| The Mage's Emporium)?$)/, ''), description: `${m[1]}. ${i[1]} rated ${p.ag.value}. New from The Mage's Emporium, free shipping on $35+.` } };
};
export default async ({ api, out, save, ROOT, fs }) => {
  const C = JSON.parse(fs.readFileSync(ROOT + 'tools/data/preorder-off.json', 'utf8'));
  const nodes = async ids => (await api(`query($i:[ID!]!){nodes(ids:$i){...on Product{${F}}}}`, { i: ids })).data.nodes;
  if (C.mode !== 'write'){
    const P = [];
    for (const t of C.tags){ let a = null; do { const r = await api(`query($a:String,$q:String){products(first:50,after:$a,query:$q){pageInfo{hasNextPage endCursor} nodes{${F}}}}`, { a, q: `tag:'pre-order' AND tag:'${t}' AND status:active` }); P.push(...r.data.products.nodes); a = r.data.products.pageInfo.hasNextPage ? r.data.products.pageInfo.endCursor : null; } while (a); }
    const seen = new Set(), L = P.filter(p => !seen.has(p.id) && seen.add(p.id)); save('preorder-read.json', L); out(`Read ${L.length} pre-order listings.`); return;
  }
  const leave = new Set(C.leave.map(String)), ids = [...new Set(C.only.map(String))].filter(i => !leave.has(i)).map(i => 'gid://shopify/Product/' + i), before = [], skipped = [], done = [];
  for (let i = 0; i < ids.length; i += 50) before.push(...(await nodes(ids.slice(i, i + 50))).filter(Boolean));
  save(`preorder-before-${C.part}.json`, before);
  const finish = msg => { save(`preorder-done-${C.part}.json`, { at: new Date().toISOString(), done, skipped, msg }); out(msg); };
  const todo = before.filter(p => { const w = !p.tags.includes('pre-order') ? 'already off' : !p.rd || p.rd.value > C.today ? 'release date' : p.status !== 'ACTIVE' ? 'not live' : plan(p).skip; if (w) skipped.push({ id: p.legacyResourceId, t: p.title, why: w }); return !w; });
  for (let i = 0; i < todo.length; i += 10){
    const now = await nodes(todo.slice(i, i + 10).map(p => p.id)), want = {};
    for (const p of now){
      const w = plan(p); if (w.skip){ skipped.push({ id: p.legacyResourceId, t: p.title, why: 'changed since: ' + w.skip }); continue; }
      const r = await api(`mutation($id:ID!,$v:[ProductVariantsBulkInput!]!,$p:ProductUpdateInput!){a:productVariantsBulkUpdate(productId:$id,variants:$v){userErrors{field message}} b:productUpdate(product:$p){userErrors{field message}}}`, { id: p.id, v: [{ id: p.variants.nodes[0].id, inventoryPolicy: 'DENY' }], p: { id: p.id, ...w } });
      const e = [...r.data.a.userErrors, ...r.data.b.userErrors]; want[p.id] = { p, w }; if (e.length){ finish(`STOPPED: ${p.title}: ${JSON.stringify(e)} (${done.length} done before it)`); process.exitCode = 1; return; }
    }
    const bad = [];
    for (const q of await nodes(Object.keys(want))){
      const { p, w } = want[q.id], a = q.variants.nodes[0], b = p.variants.nodes[0], x = [];
      if (q.title !== w.title) x.push('title'); if ([...q.tags].sort().join('|') !== [...w.tags].sort().join('|')) x.push('tags'); if (/preorder-note/.test(q.descriptionHtml) || !q.descriptionHtml.includes('book-intro')) x.push('description');
      if (/pre-?order/i.test(`${q.seo.title} ${q.seo.description}`) || q.seo.description !== w.seo.description) x.push('search text'); if (a.inventoryPolicy !== 'DENY') x.push('policy');
      if (a.price !== b.price) x.push('PRICE'); if (a.inventoryQuantity !== b.inventoryQuantity) x.push('STOCK'); if (q.handle !== p.handle) x.push('handle'); if (q.status !== p.status) x.push('status');
      if (x.length) bad.push(`${q.title}: ${x.join(', ')}`); else done.push({ id: q.legacyResourceId, t: q.title });
    }
    if (bad.length){ finish(`STOPPED on a mismatch: ${bad.join(' / ')} (${done.length} done)`); process.exitCode = 1; return; }
    console.log(done.length, 'done');
  }
  finish(`Changed and read back ${done.length} of ${ids.length}. Skipped ${skipped.length}.`);
};
