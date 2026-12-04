// One-off (Megan, Dec 3 2026): Wolverine: Snikt! and Search and Destroy Vol 1-2 were filed as editions of Gantz. They become single volumes of their own series.
export default async ({ api, out }) => {
  const fix = [['12773039046974', 'Wolverine: Snikt!', '1'], ['12773039112510', 'Search and Destroy', '1'], ['12773039145278', 'Search and Destroy', '2']]; const err = [];
  for (const [id, series, vol] of fix){ const o = 'gid://shopify/Product/' + id;
    const a = await api(`mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{message}}}`, { m: [['series', series], ['edition', 'Single'], ['volume', vol]].map(([key, value]) => ({ ownerId: o, namespace: 'custom', key, value })) }); if (a.data.metafieldsSet.userErrors.length) err.push(id + ' ' + a.data.metafieldsSet.userErrors[0].message);
    const d = await api(`mutation($m:[MetafieldIdentifierInput!]!){metafieldsDelete(metafields:$m){userErrors{message}}}`, { m: ['edition_of', 'edition_number', 'contains_volumes'].map(key => ({ ownerId: o, namespace: 'custom', key })) }); if (d.data.metafieldsDelete.userErrors.length) err.push(id + ' ' + d.data.metafieldsDelete.userErrors[0].message); }
  out('Gantz misfiles moved: 3 listings, errors ' + err.length + ' ' + err.join(' | '));
};
