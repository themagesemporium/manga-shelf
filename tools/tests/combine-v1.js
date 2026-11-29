// The app's combine() as it stood before Nov 28 2026 (commit 05c524b), kept only so the tests can prove
// that shelves with no removal notes still merge exactly as they always did. Not used by the app.
function combineV1(a, b){ const out = JSON.parse(JSON.stringify(a)); const uni = (x, y) => [...new Set((x||[]).concat(y||[]))].sort((p,q)=>p-q);
  const gone = Object.assign({}, b.gone || {}, a.gone || {}); out.gone = Object.keys(gone).length ? gone : null;
  { const fb = [...(a.fb || []), ...(b.fb || [])].filter((x, i, A) => A.findIndex(y => y.at === x.at && y.t === x.t) === i).sort((x, y) => x.at - y.at); out.fb = fb.length ? fb : null; out.msgSeen = Math.max(a.msgSeen || 0, b.msgSeen || 0) || null; const bi = Object.assign({}, b.boxIn || {}, a.boxIn || {}); out.boxIn = Object.keys(bi).length ? bi : null;
    { const eo = Object.assign({}, b.eo || {}); Object.entries(a.eo || {}).forEach(([k, v]) => { eo[k] = uni(eo[k], v); }); out.eo = Object.keys(eo).length ? eo : null; }
    out.dnf = (a.dnf && a.dnf.length) ? a.dnf : (b.dnf && b.dnf.length ? b.dnf : null); }
  Object.keys(out.series).forEach(k => { if (gone[k] && !((b.series || {})[k] && (b.series[k].t || 0) > gone[k]) && (out.series[k].t || 0) <= gone[k]) delete out.series[k]; });
  Object.entries(b.series || {}).forEach(([k, S]) => { if (gone[k] && (S.t || 0) <= gone[k]) return; const T = out.series[k]; if (!T){ out.series[k] = S; return; }
    T.v = uni(T.v, S.v); ['r','want','sell'].forEach(f => { if (S[f]) T[f] = uni(T[f], S[f]); }); if (T.want) T.want = T.want.filter(v => !T.v.includes(v));
    if (S.ed && !T.ed) T.ed = S.ed; if (S.ux && (!T.ux || (S.ux.at || 0) > (T.ux.at || 0))) T.ux = S.ux; if (S.ib) T.ib = Object.assign({}, S.ib, T.ib || {}); if (S.cvm && !T.cvm){ T.c = S.c; T.cvm = S.cvm; }
    if (S.ed && T.ed) Object.entries(S.ed).forEach(([t, E]) => { const D = T.ed[t]; if (!D){ T.ed[t] = E; return; } if (E.per && !D.per) D.per = E.per; D.v = uni(D.v, E.v); if (E.want) D.want = uni(D.want, E.want).filter(v => !D.v.includes(v)); if (E.r) D.r = uni(D.r, E.r); if (E.c) D.c = Object.assign({}, E.c, D.c || {}); });
    ['ln','cn','vr'].forEach(f => { if (S[f]) T[f] = Object.assign({}, S[f], T[f] || {}); }); Object.keys(S).forEach(f => { if (T[f] == null) T[f] = S[f]; }); });
  ['log'].forEach(f => { out[f] = Object.assign({}, b[f] || {}); Object.entries(a[f] || {}).forEach(([d, n]) => { out[f][d] = Math.max(n, out[f][d] || 0); }); });
  out.rl = Object.assign({}, b.rl || {}); Object.entries(a.rl || {}).forEach(([d, l]) => { out.rl[d] = [...new Set((out.rl[d] || []).concat(l))]; });
  out.other = Object.assign({}, b.other || {}, a.other || {}); out.goal = Object.assign({}, b.goal || {}, a.goal || {}); out.friends = Object.assign({}, b.friends || {}, a.friends || {}); out.wst = Object.assign({}, b.wst || {}, a.wst || {}); out.rec = Object.assign({}, b.rec || {}, a.rec || {}); { const va = a.visit || {}, vb = b.visit || {}; out.visit = (va.n || 0) >= (vb.n || 0) ? (a.visit || null) : b.visit; } out.recBuy = Object.assign({}, b.recBuy || {}, a.recBuy || {}); return out; }
