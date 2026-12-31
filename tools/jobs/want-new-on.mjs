// Shows "Want it new" on released, sold-out ex-pre-orders (Megan, Dec 31 2026: "Yes, add the button"). The box shows on manga and light novels labelled
// In Print unless the tag BRAND NEW is on, so the tag is swapped for "zz needs used price", which keeps marking a listing that still needs its used price
// (store-brief/used-copy-of-a-new-listing.md). Only those two tags are ever sent. tools/data/want-new-on.json: { "part": "a", "write": true|false, "ids": [...] }
export default async ({ api, out, save, ROOT, fs }) => {
  const NEW = 'zz needs used price', OLD = 'BRAND NEW', C = JSON.parse(fs.readFileSync(ROOT + 'tools/data/want-new-on.json', 'utf8')), ids = C.ids.map(i => 'gid://shopify/Product/' + i);
  const F = `id legacyResourceId title handle status productType tags totalInventory seo{title description} variants(first:3){nodes{sku price compareAtPrice inventoryPolicy inventoryQuantity}} c:metafield(namespace:"custom",key:"condition"){value} g:metafield(namespace:"mm-google-shopping",key:"condition"){value} a:metafield(namespace:"custom",key:"amazon_condition"){value} pl:metafield(namespace:"mm-google-shopping",key:"custom_label_2"){value} o:metafield(namespace:"custom",key:"out_of_print"){value} rd:metafield(namespace:"custom",key:"release_date"){value}`;
  const nodes = async i => (await api(`query($i:[ID!]!){nodes(ids:$i){...on Product{${F}}}}`, { i })).data.nodes.filter(Boolean);
  const before = []; for (let i = 0; i < ids.length; i += 50) before.push(...await nodes(ids.slice(i, i + 50)));
  save(`wantnew-before-${C.part}.json`, before); const done = [], skipped = [], finish = m => { save(`wantnew-done-${C.part}.json`, { at: new Date().toISOString(), msg: m, done, skipped }); out(m); };
  const why = p => p.status !== 'ACTIVE' ? 'not live' : !/^(Manga|Light Novel)$/i.test(p.productType) ? 'type ' + p.productType : !p.tags.includes(OLD) ? 'tag already off' : p.tags.some(t => /^(pre-order|preorder-|special-order|cond-new|bundle$|shopify collective)/i.test(t)) ? 'pre-order or special order' : /brand new|sealed|special order|pre-order/i.test(p.title) || p.variants.nodes.some(v => /-NEW$/.test(v.sku || '')) ? 'sealed or brand new' : !p.c || p.c.value !== 'Used' ? 'condition is not Used' : !p.pl || p.pl.value !== 'In Print' || (p.o && p.o.value !== 'false') ? 'not confirmed in print' : p.totalInventory !== 0 ? 'has stock' : '';
  const todo = before.filter(p => { const w = why(p); if (w) skipped.push({ id: p.legacyResourceId, t: p.title, why: w }); return !w; });
  const tally = a => JSON.stringify(a.reduce((o, s) => (o[s.why] = (o[s.why] || 0) + 1, o), {}));
  if (!C.write){ finish(`Dry run: ${todo.length} ready, skipped ${tally(skipped)}. Release dates ${todo.map(p => p.rd && p.rd.value || 'none').sort().filter((x, i, a) => !i || i === a.length - 1).join(' to ')}`); return; }
  const k = o => JSON.stringify([o.title, o.handle, o.status, o.productType, o.totalInventory, o.seo, o.variants, o.c, o.g, o.a, o.pl, o.o, o.rd]);
  for (let i = 0; i < todo.length; i += 10){
    const was = {};
    for (const p of await nodes(todo.slice(i, i + 10).map(p => p.id))){
      const w = why(p); if (w){ skipped.push({ id: p.legacyResourceId, t: p.title, why: w }); continue; } was[p.id] = p;
      const r = await api(`mutation($id:ID!,$n:[String!]!,$o:[String!]!){a:tagsAdd(id:$id,tags:$n){userErrors{field message}} b:tagsRemove(id:$id,tags:$o){userErrors{field message}}}`, { id: p.id, n: [NEW], o: [OLD] });
      const e = [...r.data.a.userErrors, ...r.data.b.userErrors]; if (e.length){ finish(`STOPPED: ${p.title}: ${JSON.stringify(e)} (${done.length} done)`); process.exitCode = 1; return; }
    }
    const bad = [];
    for (const q of Object.keys(was).length ? await nodes(Object.keys(was)) : []){ const p = was[q.id], x = [], want = [...p.tags.filter(t => t !== OLD), NEW].sort().join('|');
      if ([...q.tags].sort().join('|') !== want) x.push('tags'); if (k(q) !== k(p)) x.push('SOMETHING ELSE CHANGED');
      if (x.length) bad.push(q.title + ': ' + x.join(', ')); else done.push({ id: q.legacyResourceId, t: q.title, h: q.handle }); }
    if (bad.length){ finish(`STOPPED on a mismatch: ${bad.join(' / ')} (${done.length} right)`); process.exitCode = 1; return; }
  }
  finish(`Button on and read back ${done.length} of ${ids.length}. Skipped ${tally(skipped)}.`);
};
