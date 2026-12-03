// Nightly data completeness (Megan, Nov 26 2026): read audit (this month, plus last month on the 1st-3rd), app gaps, and today's
// listing audit with fixes. Full results stay in shop metafields claude_tmp.read_audit (+ read_audit_prev) and claude_tmp.app_gaps;
// out/ gets catalogue data only (no customer ids or messages): the app-gaps notes are reported as a count.
export default async ({ api, load, out, save }) => {
  const now = new Date(Date.now() - 5 * 3600e3); // Eastern
  const month = now.toISOString().slice(0, 7), day = +now.toISOString().slice(8, 10);
  const R = { month };
  load('read-audit.js');
  if (day <= 3){
    const d = new Date(now); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); const prev = d.toISOString().slice(0, 7);
    await window._raRun({ month: prev }); R.prev = window._RAOUT; R.prevErr = window._RA.err;
    const shop = (await api(`{shop{id}}`)).data.shop.id;
    await api(`mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){userErrors{message}}}`, { m: [{ ownerId: shop, namespace: 'claude_tmp', key: 'read_audit_prev', type: 'json', value: JSON.stringify(R.prev) }] });
  }
  await window._raRun({ month }); R.cur = window._RAOUT; R.curErr = window._RA.err;
  save('nightly-read-audit.json', R);
  out(`Read audit ${month}: missing ${R.cur.missing.length}, unmatched ${R.cur.unmatched.length}` + (R.prev ? `; ${R.prev.month}: missing ${R.prev.missing.length}, unmatched ${R.prev.unmatched.length}` : ''));
  load('app-gaps.js'); await window._agRun(); const G = window._AGOUT, AG = window._AG;
  save('nightly-gaps.json', { at: new Date().toISOString(), shelves: AG.shelves, unmatched: G.unmatched, volGaps: G.volGaps, notes: (G.notes || []).length, err: AG.err });
  out(`Gaps: ${G.unmatched.length} unmatched, ${G.volGaps.length} vol gaps, ${(G.notes || []).length} notes`);
  const tag = 'Haul-' + now.toISOString().slice(2, 4) + now.toISOString().slice(5, 7) + '-' + now.toISOString().slice(8, 10);
  load('listing-audit.js'); await window._laRun({ q: 'tag:' + tag, fix: true }); const LA = window._LA;
  save('nightly-listings.json', { tag, n: LA.n, fixed: LA.fixed, rows: LA.rows, err: LA.err });
  out(`Listing audit ${tag}: ${LA.n} listings, fixed ${LA.fixed}, still incomplete ${LA.rows.length}`);
};
