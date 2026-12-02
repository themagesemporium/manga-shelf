// One-off tidy of placeholder listings created Dec 2 2026 from app shelves: cut-off or odd titles, novels typed as manga, and a kids' book
// that picked up a Mature rating. Writes out/fix-1202.json (ids and messages only).
export default async ({ api, out, save }) => {
  const P = id => 'gid://shopify/Product/' + id; const res = { ok: 0, err: [] };
  const upd = async (id, p, mf, del, rmTags) => {
    if (p){ const r = await api(`mutation($p:ProductUpdateInput!){productUpdate(product:$p){userErrors{message}}}`, { p: { id: P(id), ...p } }); const e = r.data.productUpdate.userErrors; if (e.length) res.err.push(id + ' ' + e[0].message); }
    if (rmTags){ const r = await api(`mutation($id:ID!,$t:[String!]!){tagsRemove(id:$id,tags:$t){userErrors{message}}}`, { id: P(id), t: rmTags }); const e = r.data.tagsRemove.userErrors; if (e.length) res.err.push(id + ' ' + e[0].message); }
    if (mf){ const r = await api(`mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{message}}}`, { m: Object.entries(mf).map(([key, value]) => ({ ownerId: P(id), namespace: 'custom', key, value: String(value) })) }); const e = r.data.metafieldsSet.userErrors; if (e.length) res.err.push(id + ' ' + e[0].message); }
    if (del){ const r = await api(`mutation($m:[MetafieldIdentifierInput!]!){metafieldsDelete(metafields:$m){userErrors{field message}}}`, { m: del.map(key => ({ ownerId: P(id), namespace: 'custom', key })) }); const e = r.data.metafieldsDelete.userErrors; if (e.length) res.err.push(id + ' ' + e[0].message); }
    res.ok++; };
  const long = 'I Abandoned My Engagement Because My Sister Is a Tragic Heroine, but Somehow I Became Entangled with a Righteous Prince';
  await upd('12797372924222', null, { age_rating: 'All Ages', spice_level: '1 Sweet' }, null, ['Mature']);
  await upd('12797398417726', { title: 'Tableau Numero 20', tags: ['2612', 'backfill', 'Mature', 'outofstock', 'placeholder', 'One Shot'] }, { series: 'Tableau Numero 20', volume: '1', series_volumes: '1' });
  await upd('12797400383806', { productType: 'Light Novel' });
  await upd('12797400842558', { title: long + ' Vol 2' }, { series: long });
  await upd('12797402480958', { title: 'Avatar: The Last Airbender - The Search Part 2' }, { series: 'Avatar: The Last Airbender - The Search' });
  await upd('12797402743102', { title: 'Avatar: The Last Airbender - The Promise Part 3' }, { series: 'Avatar: The Last Airbender - The Promise' });
  await upd('12797403267390', { productType: 'Light Novel' });
  await upd('12797403431230', { productType: 'Light Novel' });
  await upd('12797403758910', { productType: 'Light Novel' });
  await upd('12797405724990', { title: 'Galaxias Vol 1' }, { series: 'Galaxias' }, null, ['One Shot']);
  await upd('12797406937406', { title: 'Yes, No, Maybe Light Novel' });
  const r = await api(`{products(first:5,query:"created_at:>'2026-12-02T13:00:00Z' AND tag:placeholder AND title:'This Night*'"){nodes{legacyResourceId title}}}`); const n = r.data.products.nodes[0];
  if (n) await upd(n.legacyResourceId, { title: "This Night's Everything" }, { series: "This Night's Everything" });
  save('fix-1202.json', res); out('Dec 2 listing tidy: ' + res.ok + ' listings touched, errors ' + res.err.length + '. ' + res.err.slice(0, 4).join(' | '));
};
