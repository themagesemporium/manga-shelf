// App error report (Nov 28 2026): adds up the errors the app noted on readers' devices, so the shop hears about a bug
// without anyone having to write in. Run by tools/nightly.mjs (every 2 hours) with window._api defined, then _aeRun().
//
// Source: each logged-in reader's mme.inbox record has er = [{m, s, at, n, v, ua}] (what went wrong, where in the app's
//   code, when, how many times, app version, kind of browser). Nothing from their shelf. Entries expire after 14 days.
// Result: shop metafield mme_app.app_errors =
//   {at, readers, distinct, list: [{m, s, users, n, first, last, v: [versions], ua: [browsers]}]}   (most readers first, top 30)
// The Packing Desk's Stats tab shows it; any chat can read it with the Shopify connector.
window._aeRun = async () => {
  const AE = window._AE = { cust: 0, inboxes: 0, readers: 0, distinct: 0, top: [], fin: false, err: [] };
  const cut = Date.now() - 14 * 864e5; const by = new Map(); let a = null, guard = 0;
  do {
    const r = await _api(`query($a:String){customers(first:100,after:$a){pageInfo{hasNextPage endCursor} nodes{id ib:metafield(namespace:"mme",key:"inbox"){value}}}}`, { a });
    if (!r.data){ if (++guard > 20){ AE.err.push('customers query kept failing'); break; } await new Promise(z => setTimeout(z, 3000)); continue; }
    for (const c of r.data.customers.nodes){ AE.cust++; if (!c.ib || !c.ib.value) continue; AE.inboxes++;
      let er = null; try { er = JSON.parse(c.ib.value).er; } catch (e) {} if (!Array.isArray(er) || !er.length) continue;
      let any = false;
      for (const e of er){ if (!e || !e.m || !(e.at > cut)) continue; any = true;
        const k = String(e.m).slice(0, 200) + '|' + String(e.s || '').slice(0, 80);
        let g = by.get(k); if (!g){ g = { m: String(e.m).slice(0, 200), s: String(e.s || '').slice(0, 300), who: new Set(), n: 0, first: e.at, last: e.at, v: new Set(), ua: new Set() }; by.set(k, g); }
        g.who.add(c.id); g.n += +e.n || 1; g.first = Math.min(g.first, e.at); g.last = Math.max(g.last, e.at); if (e.v) g.v.add(String(e.v).slice(0, 20)); if (e.ua) g.ua.add(String(e.ua).slice(0, 40)); }
      if (any) AE.readers++; }
    a = r.data.customers.pageInfo.hasNextPage ? r.data.customers.pageInfo.endCursor : null;
  } while (a);
  const list = [...by.values()].map(g => ({ m: g.m, s: g.s, users: g.who.size, n: g.n, first: g.first, last: g.last, v: [...g.v].slice(0, 4), ua: [...g.ua].slice(0, 6) }))
    .sort((x, y) => y.users - x.users || y.last - x.last).slice(0, 30);
  AE.distinct = by.size; AE.top = list.slice(0, 3).map(x => `${x.users} reader${x.users === 1 ? '' : 's'}: ${x.m.slice(0, 90)}`);
  if (AE.err.length){ AE.fin = true; return AE; }   // a partial pass would under-count: keep the last full report
  try {
    const shop = (await _api('{shop{id}}')).data.shop.id;
    const d = await _api(`mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{field message}}}`, { m: [{ ownerId: shop, namespace: 'mme_app', key: 'app_errors', type: 'json', value: JSON.stringify({ at: Date.now(), readers: AE.readers, distinct: AE.distinct, list }) }] });
    const er = d.data.metafieldsSet.userErrors; if (er && er.length) throw new Error(er[0].message);
  } catch (e) { AE.err.push(String(e && e.message || e).slice(0, 160)); }
  AE.fin = true; return AE;
};
