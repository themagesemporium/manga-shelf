// Lists edition listings (omnibus, deluxe, collector's, box set...) that still have no contains_volumes, with their ISBN, for lookup.
// Reads audit.json on the "reports" branch for candidate ids, checks them live. Writes editions-open.json (catalogue data only).
export default async ({ api, out, save }) => {
  const A = await (await fetch('https://raw.githubusercontent.com/themagesemporium/manga-shelf/reports/audit.json?' + Date.now())).json();
  const ids = A.filter(r => r.edition && r.edition !== 'Single').map(r => 'gid://shopify/Product/' + r.id); const rows = [];
  for (let i = 0; i < ids.length; i += 100){ const r = await api(`query($ids:[ID!]!){nodes(ids:$ids){... on Product{legacyResourceId title status totalInventory variants(first:1){nodes{barcodes(first:1){nodes{value}}}} cv:metafield(namespace:"custom",key:"contains_volumes"){value} ed:metafield(namespace:"custom",key:"edition"){value} eo:metafield(namespace:"custom",key:"edition_of"){value} en:metafield(namespace:"custom",key:"edition_number"){value} se:metafield(namespace:"custom",key:"series"){value} ov:metafield(namespace:"custom",key:"original_volumes"){value}}}}`, { ids: ids.slice(i, i + 100) });
    for (const n of r.data.nodes){ if (!n) continue; const v = n.variants.nodes[0]; const bc = v && v.barcodes.nodes[0] ? v.barcodes.nodes[0].value : ''; rows.push([n.legacyResourceId, n.title, bc, n.ed && n.ed.value, n.eo && n.eo.value, n.en && n.en.value, n.se && n.se.value, n.ov && n.ov.value, n.cv ? n.cv.value : '', n.totalInventory, n.status]); } }
  save('editions-open.json', rows); out('Edition listings: ' + rows.length + ', without contents: ' + rows.filter(r => !r[8]).length);
};
