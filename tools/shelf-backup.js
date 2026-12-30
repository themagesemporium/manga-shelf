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
//   mme_bak.k<slot>_d<weekday>_0.._1; "made" in _at is the profile's own creation stamp. A removed profile's copies are deleted on the next run, also when a new profile has taken its slot.
// Privacy: when a customer deletes their app data, every copy of what they had is deleted on the next run. "Delete my app data" leaves a note, mme.wiped, in the same save that erases the shelf.
//   Copies of anything saved up to that note go; copies of a shelf saved after it stay. So it works even if they logged back in before the run (Dec 30 2026), and only that button can set it off:
//   a small, empty or restarted shelf never does. An older app version leaves no note: then an erased shelf (shelf0 exactly '""', which only the button writes) still has all its copies deleted.
window._sbRun = async (opts) => {
  opts = opts || {};
  const SB = window._SB2 = { cust: 0, shelves: 0, copied: 0, parts: 0, skipped: 0, purged: 0, fin: false, err: [] };
  const PARTS = 8, now = new Date(), slot = now.getUTCDay(), today = now.toISOString().slice(0, 10);
  const blank = v => { if (v == null) return true; try { const x = JSON.parse(v); return !x; } catch (e) { return false; } };
  const need = [], kids = []; let a = null, guard = 0;
  const drop = async (id, keys) => { for (let i = 0; i < keys.length; i += 25){ const d = await _api(`mutation($m:[MetafieldIdentifierInput!]!){metafieldsDelete(metafields:$m){userErrors{field message}}}`, { m: keys.slice(i, i + 25).map(key => ({ ownerId: id, namespace: 'mme_bak', key })) });
    const er = d.data.metafieldsDelete.userErrors; if (er && er.length) throw new Error(er[0].message); } };
  do {
    const r = await _api(`query($a:String){customers(first:100,after:$a){pageInfo{hasNextPage endCursor} nodes{id m0:metafield(namespace:"mme",key:"shelf0"){value updatedAt} bk:metafield(namespace:"mme_bak",key:"d${slot}_at"){value} pf:metafield(namespace:"mme",key:"profiles"){value} wp:metafield(namespace:"mme",key:"wiped"){updatedAt}}}}`, { a });
    if (!r.data){ if (++guard > 20){ SB.err.push('customers query kept failing'); break; } await new Promise(z => setTimeout(z, 3000)); continue; }
    for (const c of r.data.customers.nodes){ SB.cust++; if (c.pf && c.pf.value) kids.push(c); if (!c.m0) continue;
      let bk = null; try { bk = c.bk && c.bk.value ? JSON.parse(c.bk.value) : null; } catch (e) {}
      const wp = c.wp && Date.parse(c.wp.updatedAt) || 0;   // Shopify's own clock, like src below, never the phone's
      if (wp){ need.push({ id: c.id, purge: wp }); if (bk && !(Date.parse(bk.src) > wp)) bk = null; }
      if (blank(c.m0.value)){ if (!wp && c.m0.value === '""') need.push({ id: c.id, purge: Infinity }); continue; }   // app data deleted: remove the copies too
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
        const ks = (await _api(`query($id:ID!){customer(id:$id){metafields(namespace:"mme_bak",first:250){nodes{key}}}}`, { id: t.id })).data.customer.metafields.nodes.map(n => n.key);   // at most 7 x 9 + 4 x 7 x 3
        const set = k => k.slice(0, k.lastIndexOf('_')), at = ks.filter(k => k.endsWith('_at')), keep = new Set();
        if (at.length && t.purge !== Infinity){ const r = await _api(`query($id:ID!){customer(id:$id){${at.map((k, i) => `a${i}:metafield(namespace:"mme_bak",key:"${k}"){value}`).join(' ')}}}`, { id: t.id });
          at.forEach((k, i) => { try { if (Date.parse(JSON.parse(r.data.customer['a' + i].value).src) > t.purge) keep.add(set(k)); } catch (e) {} }); }
        const go = ks.filter(k => !keep.has(set(k))); if (go.length){ await drop(t.id, go); SB.purged++; } continue; }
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
      const bak = C.bak.nodes.map(n => n.key).filter(k => /^k[1-4]_/.test(k)), old = new Set(bak.filter(k => !live.has(k[1])));
      const ats = bak.filter(k => live.has(k[1]) && k.endsWith('_at'));   // a slot used again: copies made for the profile that was removed carry its own creation stamp
      if (ats.length){ const q = await _api(`query($id:ID!){customer(id:$id){${ats.map((k, i) => `a${i}:metafield(namespace:"mme_bak",key:"${k}"){value}`).join(' ')}}}`, { id: c.id });
        ats.forEach((k, i) => { let made = null; try { made = JSON.parse(q.data.customer['a' + i].value).made; } catch (e) {} const p = list.find(p => String(p && p.id) === k[1]);
          if (made && p.at && made !== p.at) bak.filter(x => x.startsWith(k.slice(0, -2))).forEach(x => old.add(x)); }); }
      if (old.size){ await drop(c.id, [...old]); SB.kidsPurged++; }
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
