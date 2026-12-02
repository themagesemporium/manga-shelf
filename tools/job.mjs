// One-off shop jobs (GitHub Actions, workflow "Shop job"): the same sign-in and window._api shim as tools/nightly.mjs, for audits and bulk
// fixes that would otherwise need a Shopify admin tab in Chrome. Results go to out/*.json, which the workflow commits to the "reports"
// branch. This repo is public: reports hold catalogue data only, never customer ids, names, emails or messages.
//   node tools/job.mjs audit            every own manga / light novel listing with its series fields (out/audit.json)
//   node tools/job.mjs gaps             books on app shelves the shop has no listing for (out/gaps.json; names and counts only)
//   node tools/job.mjs run <file.mjs>   run tools/jobs/<file.mjs>: export default async ({ api, load, out, save, ROOT }) => {...}
import fs from 'node:fs';
const SHOP = 'the-mages-emporium.myshopify.com', VER = '2026-10', ROOT = new URL('..', import.meta.url).pathname;
const out = (...a) => { console.log(...a); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, a.join(' ') + '\n\n'); };
const id = process.env.SHOPIFY_CLIENT_ID, secret = process.env.SHOPIFY_CLIENT_SECRET;
if (!id || !secret){ out('Missing SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET secrets.'); process.exit(1); }
const tr = await fetch(`https://${SHOP}/admin/oauth/access_token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }) });
const tj = await tr.json().catch(() => ({}));
if (!tj.access_token){ out('Could not get a store token:', tr.status, JSON.stringify(tj).slice(0, 300)); process.exit(1); }
const TOKEN = tj.access_token; out('Token scopes:', String(tj.scope || '').slice(0, 600));
globalThis.window = globalThis;
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { const s = String(u); const m = s.match(/^https:\/\/raw\.githubusercontent\.com\/themagesemporium\/manga-shelf\/main\/([^?]+)/); if (m) return new Response(fs.readFileSync(ROOT + m[1])); return realFetch(u, o); };
const api = window._api = async (query, variables) => {
  for (let i = 0; i < 8; i++){
    const r = await realFetch(`https://${SHOP}/admin/api/${VER}/graphql.json`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': TOKEN }, body: JSON.stringify({ query, variables }) });
    if (r.status === 429 || r.status >= 500){ await new Promise(z => setTimeout(z, 2000 * (i + 1))); continue; }
    const j = await r.json(); if (j.errors && JSON.stringify(j.errors).includes('THROTTLED')){ await new Promise(z => setTimeout(z, 3000 * (i + 1))); continue; }
    if (j.errors) console.log('GraphQL error:', JSON.stringify(j.errors).slice(0, 400));
    if (!j.data) throw new Error('Shopify refused: ' + JSON.stringify(j.errors || j).slice(0, 400));
    return j;
  }
  throw new Error('Shopify API kept throttling');
};
const load = f => (0, eval)(fs.readFileSync(ROOT + 'tools/' + f, 'utf8'));
fs.mkdirSync(ROOT + 'out', { recursive: true });
const save = (name, data) => { fs.writeFileSync(ROOT + 'out/' + name, typeof data === 'string' ? data : JSON.stringify(data)); out('Wrote out/' + name); };
const job = process.argv[2], arg = process.argv[3];
const MF = ['series', 'volume', 'author', 'genre', 'genres', 'themes', 'audience', 'age_rating', 'series_volumes', 'series_status', 'has_anime', 'anime_title', 'spice_level', 'content_notes', 'language', 'original_status', 'original_volumes', 'edition', 'edition_of', 'contains_volumes', 'edition_number', 'publisher'];
if (job === 'audit'){
  const q = MF.map(k => `${k}:metafield(namespace:"custom",key:"${k}"){value}`).join(' ');
  const rows = []; let a = null, pages = 0;
  do { const r = await api(`query($a:String){products(first:100,after:$a,query:"tag:'Mage Books' AND (product_type:Manga OR product_type:'Light Novel')"){pageInfo{hasNextPage endCursor} nodes{legacyResourceId title handle status productType vendor totalInventory tags createdAt featuredMedia{preview{image{url}}} ${q}}}}`, { a });
    for (const p of r.data.products.nodes){ const o = { id: p.legacyResourceId, t: p.title, h: p.handle, st: p.status[0], pt: p.productType === 'Manga' ? 'M' : 'L', v: p.vendor, inv: p.totalInventory, tg: p.tags.filter(t => /^(Bundle|placeholder|collection-fill|outofstock|One-shot|.* Language|Bilingual|Ex Library|zz .*)$/i.test(t)), im: p.featuredMedia && p.featuredMedia.preview && p.featuredMedia.preview.image ? 1 : 0, c: p.createdAt.slice(0, 10) };
      MF.forEach(k => { if (p[k] && p[k].value != null && p[k].value !== '' && p[k].value !== '[]') o[k] = p[k].value; }); rows.push(o); }
    a = r.data.products.pageInfo.hasNextPage ? r.data.products.pageInfo.endCursor : null; if (++pages % 20 === 0) console.log(pages, 'pages', rows.length);
  } while (a);
  save('audit.json', rows); out(`Audit: ${rows.length} listings.`);
} else if (job === 'gaps'){
  load('app-gaps.js'); await window._agRun(); const G = window._AGOUT, AG = window._AG;
  save('gaps.json', { at: new Date().toISOString(), shelves: AG.shelves, unmatched: G.unmatched, volGaps: G.volGaps, notes: (G.notes || []).length });
  out(`Gaps: ${AG.shelves} shelves, ${G.unmatched.length} unmatched names, ${G.volGaps.length} series with missing volumes, ${(G.notes || []).length} notes or messages waiting.${AG.err.length ? ' Errors: ' + AG.err.length : ''}`);
} else if (job === 'run' && arg && /^[\w.-]+\.mjs$/.test(arg)){
  const mod = await import(ROOT + 'tools/jobs/' + arg); await mod.default({ api, load, out, save, ROOT, fs });
} else { out('Unknown job: ' + job); process.exit(1); }
