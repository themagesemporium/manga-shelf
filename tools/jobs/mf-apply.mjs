// Sets custom.* product metafields from tools/data/mf-apply.json: { "note": "...", "onlyEmpty": true|false, "rows": [[productId, key, value], ...] }.
// With onlyEmpty, a field that already has a value on that product is left alone (checked live, right before writing).
// Types come from the store's metafield definitions, so no type is sent. Writes out/mf-apply-result.json (counts and errors only).
export default async ({ api, out, save, ROOT, fs }) => {
  const D = JSON.parse(fs.readFileSync(ROOT + 'tools/data/mf-apply.json', 'utf8')); let rows = D.rows; const res = { note: D.note, asked: rows.length, skippedFilled: 0, set: 0, err: [] };
  if (D.onlyEmpty){ const keys = [...new Set(rows.map(r => r[1]))]; const q = keys.map(k => `${k}:metafield(namespace:"custom",key:"${k}"){value}`).join(' '); const ids = [...new Set(rows.map(r => String(r[0])))]; const cur = {};
    for (let i = 0; i < ids.length; i += 100){ const r = await api(`query($ids:[ID!]!){nodes(ids:$ids){... on Product{legacyResourceId ${q}}}}`, { ids: ids.slice(i, i + 100).map(x => 'gid://shopify/Product/' + x) });
      (r.data.nodes || []).forEach(n => { if (n) cur[n.legacyResourceId] = n; }); }
    rows = rows.filter(([id, k]) => { const n = cur[id]; if (!n){ res.err.push('missing product ' + id); return false; } const v = n[k] && n[k].value; if (v != null && v !== '' && v !== '[]'){ res.skippedFilled++; return false; } return true; }); }
  for (let i = 0; i < rows.length; i += 25){ const m = rows.slice(i, i + 25).map(([id, key, value]) => ({ ownerId: 'gid://shopify/Product/' + id, namespace: 'custom', key, value: String(value) }));
    const r = await api(`mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){metafields{id} userErrors{field message}}}`, { m }); const ue = r.data.metafieldsSet.userErrors;
    if (ue.length){ res.err.push(JSON.stringify(ue).slice(0, 300) + ' @' + i); /* one bad row fails the whole call: retry that batch one by one */
      for (const one of m){ const r1 = await api(`mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{field message}}}`, { m: [one] }); if (r1.data.metafieldsSet.userErrors.length) res.err.push(one.ownerId.split('/').pop() + ' ' + one.key + ': ' + r1.data.metafieldsSet.userErrors[0].message); else res.set++; } }
    else res.set += m.length;
    if ((i / 25) % 40 === 0) console.log(i, '/', rows.length); }
  save('mf-apply-result.json', res); out(`Metafields (${D.note || ''}): asked ${res.asked}, already filled ${res.skippedFilled}, set ${res.set}, errors ${res.err.length}. ${res.err.slice(0, 5).join(' | ')}`);
};
