// Looks up series facts on AniList (free public API) for the series in tools/data/meta-need.json: Japan/original status, original volume
// count and audience (demographic). Lookup only: writes out/anilist.json for review; tools/jobs/meta-apply.mjs applies it.
// A result is kept only when a title AniList knows the work by (English, romaji or a synonym) equals the shop's series name once both are
// normalised, and the format matches (manga vs novel). Megan, Dec 2 2026: fill in missing series info across the shop.
export default async ({ out, save, ROOT, fs }) => {
  const need = JSON.parse(fs.readFileSync(ROOT + 'tools/data/meta-need.json', 'utf8'));
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\((manga|light novel|novel)\)/g, ' ').replace(/[’'`]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(the|a|an) /, '').replace(/ (the )?(manga|light novel|novel)$/, '');
  const F = 'id format status volumes countryOfOrigin title{romaji english} synonyms tags{name} startDate{year}';
  const rows = [], miss = []; let reqs = 0, t0 = Date.now();
  const ask = async (batch) => {
    const q = 'query{' + batch.map(([s, pt], i) => `a${i}:Page(perPage:6){media(search:${JSON.stringify(s.replace(/\s*\((manga|light novel)\)\s*/ig, ' ').trim())},type:MANGA,format_in:[${pt === 'L' ? 'NOVEL' : 'MANGA,ONE_SHOT'}]){${F}}}`).join(' ') + '}';
    for (let i = 0; i < 6; i++){
      const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ query: q }) }); reqs++;
      if (r.status === 429){ const w = (+r.headers.get('retry-after') || 30) + 2; await new Promise(z => setTimeout(z, w * 1000)); continue; }
      const j = await r.json().catch(() => null); if (j && j.data) return j.data; await new Promise(z => setTimeout(z, 4000));
    } return null; };
  const N = 5;
  for (let i = 0; i < need.length; i += N){
    const batch = need.slice(i, i + N); const d = await ask(batch);
    batch.forEach(([s, pt, f], k) => { const L = d && d['a' + k] ? d['a' + k].media : null; if (!L){ miss.push([s, pt, 'err']); return; }
      const ns = norm(s); const hit = L.filter(m => [m.title.english, m.title.romaji, ...(m.synonyms || [])].some(t => norm(t) === ns));
      if (hit.length !== 1){ miss.push([s, pt, hit.length ? 'several' : 'none', L.slice(0, 2).map(m => m.title.english || m.title.romaji)]); return; }
      const m = hit[0]; const tg = (m.tags || []).map(t => t.name); const demo = ['Shounen', 'Shoujo', 'Seinen', 'Josei', 'Kids'].filter(x => tg.includes(x));
      rows.push([s, pt, f, m.id, m.title.english || m.title.romaji, m.format, m.status, m.volumes || 0, demo.join('/'), m.countryOfOrigin, (m.startDate || {}).year || 0]); });
    if ((i / N) % 40 === 0) save('anilist.json', { at: new Date().toISOString(), partial: i + N < need.length, rows, miss }); /* checkpoint: a timeout no longer loses the run */
    if ((i / N) % 40 === 0) console.log(i, '/', need.length, 'matched', rows.length, 'requests', reqs, Math.round((Date.now() - t0) / 1000) + 's');
    await new Promise(z => setTimeout(z, 2100));
  }
  save('anilist.json', { at: new Date().toISOString(), rows, miss });
  out(`AniList lookup: ${need.length} series asked, ${rows.length} matched, ${miss.length} not matched.`);
};
