// One-off: the Dec 2 placeholder "This Night’s Everything GN" gets its proper title and series name.
export default async ({ api, out }) => {
  const r = await api(`{products(first:20,query:"tag:placeholder AND tag:2612 AND title:Everything"){nodes{id title}}}`); const n = r.data.products.nodes.find(x => /^This Night.s Everything GN$/.test(x.title));
  if (!n) return out('This Night: not found');
  await api(`mutation($p:ProductUpdateInput!){productUpdate(product:$p){userErrors{message}}}`, { p: { id: n.id, title: "This Night's Everything" } });
  await api(`mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{message}}}`, { m: [{ ownerId: n.id, namespace: 'custom', key: 'series', value: "This Night's Everything" }] }); out('This Night: fixed');
};
