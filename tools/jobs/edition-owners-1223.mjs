// One-off (Dec 23 2026): before correcting omnibus numbers that were filed wrong ("Omnibus Vol 10-12" as number 1), count how many shelves hold
// those editions, per series / type / number. Counts only, never who. Also saves the live snapshot so the store search can be tested against real data.
export default async ({ api, out, save }) => {
  const BASES = ['Attack on Titan', 'Bleach', 'D Gray Man', 'Gravitation Collection', 'Gravitation', 'Naruto', 'Noragami Stray God', 'Ranma 1/2', 'Shaman King', 'The Seven Deadly Sins', 'Witch Buster', 'Amazing Agent Luna', 'Hana-Kimi', 'High-Rise Invasion', 'Real Account', "Zero's Familiar", 'Astro Boy', 'Gunsmith Cats', "H.P. Lovecraft's At the Mountains of Madness", 'Rosario + Vampire', 'Vampire Knight', 'Tokyo Revengers'];
  const nn = n => String(n || '').toLowerCase().replace(/\((manga|english|paperback|light novel)\)/g, ' ').replace(/^(the|a|an)\s+/, '').replace(/[’']/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
  const cfg = await (await fetch('https://raw.githubusercontent.com/themagesemporium/manga-shelf/main/config.json')).json(); const SN = await (await fetch(cfg.snap)).json(); save('snap.json', SN);
  const want = new Map(); BASES.forEach(b => want.set(nn(b), b)); Object.entries(SN.al || {}).forEach(([a, k]) => { const e = SN.s[k]; if (e && want.has(nn(e.n))) want.set(a, want.get(nn(e.n))); });
  const unGz = async b => { const bin = Uint8Array.from(atob(b), c => c.charCodeAt(0)); return await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); };
  const MF = [...Array(8).keys()].map(i => `m${i}:metafield(namespace:"mme",key:"shelf${i}"){value}`).join(' ');
  const C = {}; let a = null, shelves = 0, bad = 0;
  do { const r = await api(`query($a:String){customers(first:100,after:$a){pageInfo{hasNextPage endCursor} nodes{id ${MF}}}}`, { a });
    for (const n of r.data.customers.nodes){ const s = [...Array(8).keys()].map(i => n['m' + i]).filter(Boolean).map(x => { try { return JSON.parse(x.value); } catch (e){ return x.value; } }).join(''); if (!s) continue;
      let S; try { S = JSON.parse(await unGz(s)); } catch (e){ bad++; continue; } shelves++;
      for (const [k, x] of Object.entries(S.series || {})){ if (!x || !x.ed) continue; const b = want.get(nn(x.n)) || (SN.s[k] && want.get(nn(SN.s[k].n))); if (!b) continue;
        for (const [t, E] of Object.entries(x.ed)) for (const f of ['v', 'want', 'r']) for (const v of (E[f] || [])){ const q = `${b}|${t}|${f}|${v}${E.c && E.c[v] ? ' (own span ' + E.c[v] + ')' : ''}`; C[q] = (C[q] || 0) + 1; } } }
    a = r.data.customers.pageInfo.hasNextPage ? r.data.customers.pageInfo.endCursor : null; } while (a);
  save('edition-owners.json', C); out(`Edition owners: ${shelves} shelves read, ${bad} unreadable, ${Object.keys(C).length} series/number rows.`);
};
