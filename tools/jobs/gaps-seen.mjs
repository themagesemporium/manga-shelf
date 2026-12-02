// Marks the app-shelf gaps in the "reports" branch's gaps.json as handled, so the 2-hourly run reports only new names (Megan, Dec 2 2026:
// the whole list was worked: listings created, aliases added, or held on the "App shelf books not listed" sheet). Customer notes are left alone.
export default async ({ load, out, save }) => {
  const G = await (await fetch('https://raw.githubusercontent.com/themagesemporium/manga-shelf/reports/gaps.json?' + Date.now())).json();
  load('app-gaps.js');
  const normName = n => String(n || '').toLowerCase().replace(/\((manga|english|paperback|light novel)\)/g, ' ').replace(/^(the|a|an)\s+/, '').replace(/[’']/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
  const keys = [...G.unmatched.map(u => normName(u[0]) + (u[1] ? '|ln' : '')), ...G.volGaps.map(v => 'vol|' + v[0] + '|' + v[3].join(','))];
  const r = await window._agMarkSeen(keys); save('gaps-seen.json', { marked: keys.length, result: r }); out('Gaps marked handled: ' + keys.length + ' (' + r + ')');
};
