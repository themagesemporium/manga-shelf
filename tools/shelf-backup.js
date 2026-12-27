// Shelf backups (Nov 28 2026): a rolling week of copies of every app shelf, so a bad save can be undone.
// Run by tools/nightly.mjs (every 2 hours) with window._api defined, then _sbRun(). Progress in window._SB2.
//
// Where: on the customer, namespace mme_bak. One slot per weekday (0 = Sunday ... 6 = Saturday, UTC):
//   mme_bak.d<slot>_at          {"at": "<when the copy was made>", "n": <parts>, "src": "<shelf0 updatedAt>"}
//   mme_bak.d<slot>_0 .. _<n-1> the shelf parts, copied exactly as they sit in mme.shelf0..7
// When: a slot is written at most once a day, and only if the shelf changed since that slot was last written.
//   So each slot holds the shelf as it stood at the first run of that day, and an unchanged shelf is never re-copied.
// Restore: copy mme_bak.d<slot>_0.._<n-1> back onto mme.shelf0.._<n-1> (set the remaining mme.shelf parts to "null"),
//   while the customer is idle. The app picks it up the next time it opens. Steps are in the Working Notes doc.
// Family profiles (Dec 27 2026): the extra shelves in mme.kid<slot>_0.._1 (listed in mme.profiles) get the same rolling week, as mme_bak.k<slot>_d<weekday>_at and
//   mme_bak.k<slot>_d<weekday>_0.._1; "made" in _at is the profile's own creation stamp. A removed profile's copies are deleted on the next run.
// Privacy: when a customer deletes their app data (shelf0 blanked), every backup slot is deleted on the next run.
window._sbRun = async (opts) => {
  opts = opts || {};
  const SB = window._SB2 = { cust: 0, shelves: 0, copied: 0, parts: 0, skipped: 0, purged: 0, fin: false, err: [] };
  const PARTS = 8, now = new Date(), slot = now.getUTCDay(), today = now.toISOString().slice(0, 10);
  const blank = v => { if (v == null) return true; try { const x = JSON.parse(v); return !x; } catch (e) { return false; } };
  const need = [], kids = []; let a = null, guard = 0;
  do {
    const r = await _api(`query($a:String){customers(first:100,after:$a){pageInfo{hasNextPage endCursor} nodes{id m0:metafield(namespace:"mme",key:"shelf0"){value updatedAt} bk:metafield(namespace:"mme_bak",key:"d${slot}_at"){value} pf:metafield(namespace:"mme",key:"profiles"){value}}}}`, { a });
    if (!r.data){ if (++guard > 20){ SB.err.push('customers query kept failing'); break; } await new Promise(z => setTimeout(z, 3000)); continue; }
    for (const c of r.data.customers.nodes){ SB.cust++; if (c.pf && c.pf.value) kids.push(c); if (!c.m0) continue;
      let bk = null; try { bk = c.bk && c.bk.value ? JSON.parse(c.bk.value) : null; } catch (e) {}
      if (blank(c.m0.value)){ if (bk) need.push({ id: c.id, purge: true }); continue; }   // app data deleted: remove the copies too
      SB.shelves++;
      if (bk && bk.at && String(bk.at).slice(0, 10) === today){ SB.skipped++; continue; }  // today's copy already made
      if (bk && bk.at && Date.parse(c.m0.updatedAt) <= Date.parse(bk.at)){ SB.skipped++; continue; }              // unchanged since this slot was written
      need.push({ id: c.id, src: c.m0.updatedAt }); }
    a = r.data.customers.pageInfo.hasNextPage ? r.data.customers.pageInfo.endCursor : null;
  } while (a);
  const MF = [...Array(PARTS).keys()].map(i => `m${i}:metafield(namespace:"mme",key:"shelf${i}"){value type}`).join(' ');
  for (const t of need){
    if (opts.max && SB.copied >= opts.max) break;
    try {
      if (t.purge){
        for (let more = true, turn = 0; more && turn < 6; turn++){ const r = await _api(`query($id:ID!){customer(id:$id){metafields(namespace:"mme_bak",first:100){nodes{namespace key}}}}`, { id: t.id });
        const ks = r.data.customer.metafields.nodes; more = ks.length === 100; if (!ks.length) break;
        for (let i = 0; i < ks.length; i += 25){ const d = await _api(`mutation($m:[MetafieldIdentifierInput!]!){metafieldsDelete(metafields:$m){userErrors{field message}}}`, { m: ks.slice(i, i + 25).map(k => ({ ownerId: t.id, namespace: k.namespace, key: k.key })) });
          const er = d.data.metafieldsDelete.userErrors; if (er && er.length) throw new Error(er[0].message); }
        } SB.purged++; continue; }
      const r = await _api(`query($id:ID!){customer(id:$id){${MF} old:metafield(namespace:"mme_bak",key:"d${slot}_at"){value}}}`, { id: t.id });
      const c = r.data.customer; const vals = [];
      for (let i = 0; i < PARTS; i++){ const m = c['m' + i]; if (!m || blank(m.value)) break; vals.push(m.value); }
      if (!vals.length) continue;
      let oldN = 0; try { oldN = c.old && c.old.value ? (JSON.parse(c.old.value).n || 0) : 0; } catch (e) {}
      const m = vals.map((v, i) => ({ ownerId: t.id, namespace: 'mme_bak', key: `d${slot}_${i}`, type: 'json', value: v }));
      for (let i = vals.length; i < oldN; i++) m.push({ ownerId: t.id, namespace: 'mme_bak', key: `d${slot}_${i}`, type: 'json', value: 'null' });   // last week's copy was longer
      m.push({ ownerId: t.id, namespace: 'mme_bak', key: `d${slot}_at`, type: 'json', value: JSON.stringify({ at: new Date().toISOString(), n: vals.length, src: t.src }) });
      const d = await _api(`mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{field message}}}`, { m });
      const er = d.data.metafieldsSet.userErrors; if (er && er.length) throw new Error(er[0].message);
      SB.copied++; SB.parts += vals.length;
    } catch (e) { SB.err.push(t.id.split('/').pop() + ': ' + String(e && e.message || e).slice(0, 160)); if (SB.err.length >= 5) break; }   // e.g. a missing permission: stop, don't hammer
  }
  /* family profiles: the same rolling week for each extra shelf, and no copies of a shelf that was removed */
  SB.kids = 0; SB.kidsPurged = 0;
  for (const c of kids){ try {
      let list = null; try { list = JSON.parse(c.pf.value); } catch (e) {} if (!Array.isArray(list)) continue;
      const r = await _api(`query($id:ID!){customer(id:$id){${[1, 2, 3, 4].map(k => [0, 1].map(i => `k${k}_${i}:metafield(namespace:"mme",key:"kid${k}_${i}"){value updatedAt}`).join(' ') + ` b${k}:metafield(namespace:"mme_bak",key:"k${k}_d${slot}_at"){value}`).join(' ')} bak:metafields(namespace:"mme_bak",first:250){nodes{namespace key}}}}`, { id: c.id });
      const C = r.data.customer, live = new Set(list.map(p => String(p && p.id)));
      const old = C.bak.nodes.filter(n => /^k[1-4]_/.test(n.key) && !live.has(n.key[1]));
      for (let i = 0; i < old.length; i += 25){ const d = await _api(`mutation($m:[MetafieldIdentifierInput!]!){metafieldsDelete(metafields:$m){userErrors{field message}}}`, { m: old.slice(i, i + 25).map(k => ({ ownerId: c.id, namespace: k.namespace, key: k.key })) });
        const er = d.data.metafieldsDelete.userErrors; if (er && er.length) throw new Error(er[0].message); SB.kidsPurged++; }
      for (const p of list){ const k = p && p.id; if (!/^[1-4]$/.test(k)) continue; const m0 = C[`k${k}_0`]; if (!m0 || blank(m0.value)) continue;
        let bk = null; try { bk = C['b' + k] && C['b' + k].value ? JSON.parse(C['b' + k].value) : null; } catch (e) {}
        if (bk && bk.made === p.at && (String(bk.at).slice(0, 10) === today || Date.parse(m0.updatedAt) <= Date.parse(bk.at))) continue;
        const m1 = C[`k${k}_1`], vals = [m0.value].concat(m1 && !blank(m1.value) ? [m1.value] : []);
        const m = [0, 1].map(i => ({ ownerId: c.id, namespace: 'mme_bak', key: `k${k}_d${slot}_${i}`, type: 'json', value: vals[i] || 'null' }));
        m.push({ ownerId: c.id, namespace: 'mme_bak', key: `k${k}_d${slot}_at`, type: 'json', value: JSON.stringify({ at: new Date().toISOString(), n: vals.length, src: m0.updatedAt, made: p.at }) });
        const d = await _api(`mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{field message}}}`, { m }); const er = d.data.metafieldsSet.userErrors; if (er && er.length) throw new Error(er[0].message); SB.kids++; }
    } catch (e) { SB.err.push(c.id.split('/').pop() + ' (profile): ' + String(e && e.message || e).slice(0, 160)); if (SB.err.length >= 5) break; } }
  SB.fin = true; return SB;
};
