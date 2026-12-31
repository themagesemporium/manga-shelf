// Marks released, sold-out ex-pre-orders as Used (Megan, Dec 31 2026: "Yes, mark them used"). Condition only: custom.condition, the Google condition
// and "New from" -> "Used from" in the search text. Price, stock, tags, name, web address, status and the Amazon condition field are never sent.
// The BRAND NEW tag stays on purpose: it marks a listing that still needs its used price (store-brief/used-copy-of-a-new-listing.md), and it keeps the
// "Want it new" / "Find it for me" boxes as they are. tools/data/mark-used.json: { "part": "a", "write": true|false, "ids": [productId, ...] }
export default async ({ api, out, save, ROOT, fs }) => {
  const C = JSON.parse(fs.readFileSync(ROOT + 'tools/data/mark-used.json', 'utf8')), ids = C.ids.map(i => 'gid://shopify/Product/' + i);
  const F = `id legacyResourceId title handle status tags totalInventory seo{title description} variants(first:3){nodes{sku price inventoryPolicy inventoryQuantity}} c:metafield(namespace:"custom",key:"condition"){value type} g:metafield(namespace:"mm-google-shopping",key:"condition"){value type} a:metafield(namespace:"custom",key:"amazon_condition"){value} pl:metafield(namespace:"mm-google-shopping",key:"custom_label_2"){value}`;
  const nodes = async i => (await api(`query($i:[ID!]!){nodes(ids:$i){...on Product{${F}}}}`, { i })).data.nodes.filter(Boolean);
  const before = []; for (let i = 0; i < ids.length; i += 50) before.push(...await nodes(ids.slice(i, i + 50)));
  save(`used-before-${C.part}.json`, before); const done = [], skipped = [], finish = m => { save(`used-done-${C.part}.json`, { at: new Date().toISOString(), msg: m, done, skipped }); out(m); };
  const why = p => p.status !== 'ACTIVE' ? 'not live' : p.totalInventory !== 0 || p.variants.nodes.some(v => v.inventoryQuantity !== 0) ? 'has stock' : p.tags.some(t => /^(pre-order|preorder-|special-order|cond-new|bundle$)/i.test(t)) ? 'pre-order or special order' : /brand new|sealed|special order|pre-order/i.test(p.title) || p.variants.nodes.some(v => /-NEW$/.test(v.sku || '')) ? 'sealed or brand new' : !p.c || p.c.value !== 'New' ? 'condition is not New' : !/New from The Mage's Emporium/.test(p.seo.description || '') ? 'search text' : '';
  const sd = p => p.seo.description.replace("New from The Mage's Emporium", "Used from The Mage's Emporium");
  const todo = before.filter(p => { const w = why(p); if (w) skipped.push({ id: p.legacyResourceId, t: p.title, why: w }); return !w; });
  if (!C.write){ finish(`Dry run: ${todo.length} ready, ${skipped.length} skipped. In print ${todo.filter(p => p.pl && p.pl.value === 'In Print').length}. Google condition types ${JSON.stringify([...new Set(todo.map(p => p.g && p.g.type + ':' + p.g.value))])}, Amazon ${JSON.stringify([...new Set(todo.map(p => p.a && p.a.value))])}`); return; }
  for (let i = 0; i < todo.length; i += 10){
    const was = {};
    for (const p of await nodes(todo.slice(i, i + 10).map(p => p.id))){
      const w = why(p); if (w){ skipped.push({ id: p.legacyResourceId, t: p.title, why: w }); continue; } was[p.id] = p;
      const m = [{ ownerId: p.id, namespace: 'custom', key: 'condition', type: p.c.type, value: 'Used' }, { ownerId: p.id, namespace: 'mm-google-shopping', key: 'condition', type: p.g ? p.g.type : 'single_line_text_field', value: 'used' }];
      const r = await api(`mutation($m:[MetafieldsSetInput!]!,$p:ProductUpdateInput!){a:metafieldsSet(metafields:$m){userErrors{field message}} b:productUpdate(product:$p){userErrors{field message}}}`, { m, p: { id: p.id, seo: { title: p.seo.title, description: sd(p) } } });
      const e = [...r.data.a.userErrors, ...r.data.b.userErrors]; if (e.length){ finish(`STOPPED: ${p.title}: ${JSON.stringify(e)} (${done.length} done)`); process.exitCode = 1; return; }
    }
    const bad = [];
    for (const q of Object.keys(was).length ? await nodes(Object.keys(was)) : []){ const p = was[q.id], x = [], k = o => JSON.stringify([o.title, o.handle, o.status, [...o.tags].sort(), o.totalInventory, o.variants, o.a, o.pl]);
      if (!q.c || q.c.value !== 'Used' || !q.g || q.g.value !== 'used') x.push('condition'); if (q.seo.description !== sd(p) || (q.seo.title || '') !== (p.seo.title || '')) x.push('search text'); if (k(q) !== k(p)) x.push('SOMETHING ELSE CHANGED');
      if (x.length) bad.push(q.title + ': ' + x.join(', ')); else done.push({ id: q.legacyResourceId, t: q.title }); }
    if (bad.length){ finish(`STOPPED on a mismatch: ${bad.join(' / ')} (${done.length} right)`); process.exitCode = 1; return; }
  }
  finish(`Marked used and read back ${done.length} of ${ids.length}. Skipped ${skipped.length}.`);
};
