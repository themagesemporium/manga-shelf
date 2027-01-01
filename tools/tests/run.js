// Tests for the app's saving code. Run before every change to index.html or tools/shelf-backup.js:
//     node tools/tests/run.js
// GitHub also runs them on every push (.github/workflows/tests.yml) and emails the repo owner when they fail.
// They cover: (1) the whole app script still parses; (2) combine(): shelves with no removal notes merge exactly as the
// original code did (8,000 random shelves), account-only extras survive, removed books stay removed, login guards;
// (3) the save flow against a fake Shopify: checked saves, a conflict merged and re-saved, every fallback to the plain
// save, a brand-new account, and a full shelf surviving pull -> push unchanged; (4) the shelf backup job on fake customers.
// The tests read the functions straight out of index.html (by the start of their first line), so they always test the live code.
const fs=require('fs'),zlib=require('zlib'),assert=require('assert'),path=require('path');
const ROOT=path.join(__dirname,'..','..')+path.sep;
const HTML=fs.readFileSync(ROOT+'index.html','utf8');
// 1. the app script parses
{ const a=HTML.indexOf('<script>\n(() => {'); assert(a>0,'app script not found'); const b=HTML.indexOf('>',a)+1, e=HTML.indexOf('</script>',b); new Function(HTML.slice(b,e)); }
function grab(starts){ const L=HTML.split('\n'); return starts.map(st=>{ const idx=L.map((l,i)=>l.startsWith(st)?i:-1).filter(i=>i>=0); assert(idx.length===1,'expected exactly one line starting with: '+st+' (found '+idx.length+')'); let j=idx[0]+1; while(j<L.length&&(L[j].startsWith('  ')||L[j].startsWith('\t'))) j++; if(L[j]==='}'||L[j]==='};') j++; return L.slice(idx[0],j).join('\n'); }).join('\n'); }
const SRC=grab(['const cvNames = ','const cvCount = ','const edSay = ','const bookN = ','const ED_SAY = ','function bookSplit(','const bookSay = ','const covSay = ','const ED_TYPES = ','const handleize = ','function langOf(','function langFromName(','const badKey = ','function keyFix(','function dayKey(','let pullBlank = ','const shelfBooks = ','const shelfLast = ','function askWhy(','function keepAccount(','let DG = true;','const mfq = ','const dgErr = ','const PARTS = 8','const SK = ','async function acctPull(','function shelfBody(','async function acctPush(','function shelfCount(','const mergeOpen = ','async function mergeKeep(','function applyBody(','function rmSnap(','function rmTrack(','function rmMerge(','function rmApply(','function keepBoth(','function mvdDrop(','function combine(a, b)','function setVols(','function takeOff(','function removeSeries(','function xpHeld(','const sideOf = ','const sideNew = ','function sideIn(','const sideOwe = ','function goneFix(','function goneMine(','function edCount(','const edLive = ','function edNote(','function edEver(','function volsEver(','function edAdd(','function keepReviews(','function restoreReviews(','const normName = ','function isLN(','function ints(','let WB = ','function baseName(','function wbKey(','function everDone(','let rdAct = ','function rdMap(','function rdDone(','function calReads(','function info(','const ED_KNOWN = ','function edKnown(','function edStop(','function edRange(','const edSpan = ','function edRaw(','function edCov(','let finT = null;','function finState(','function finNote(']);
// ---- stand-ins for the rest of the app
const store={}; const ls={get:k=>k in store?JSON.parse(store[k]):null,set:(k,v)=>{store[k]=JSON.stringify(v)}};
let shelf={series:{}}, rmBase=null, acct=null, shopMsgs,boxes,holds,mergeAsk=null,storeWish=null,SNAP=null,current=null,acctChg=0,acctT=null, RMFLAG=null;
const rmOn=()=>!!RMFLAG;   // the tests switch the removal notes on and off themselves
const gzB64=async s=>zlib.gzipSync(Buffer.from(s)).toString('base64'), unGzB64=async b=>zlib.gunzipSync(Buffer.from(b,'base64')).toString();
const inboxData=()=>({}),siteMirror=()=>[],livePush=()=>{},wishPush=async()=>{},track=()=>{},renderAll=()=>{},renderFinds=()=>{},renderSeries=()=>{},msgUI=()=>{},staffDevice=()=>{},langMigrate=()=>{},edMigrate=()=>{},acctSave=()=>{},feedNote=()=>{};
const live=new Map(); function snapEntry(k){ return SNAP&&SNAP.s[k]?[k,SNAP.s[k]]:null; }   // the shop's data, for the edition tests
let soonN={}; const soonOf=k=>soonN[k]||0;   // volumes still on pre-order
const save=()=>{goneFix();rmTrack();};   // the parts of the real save() that change the shelf
let acctGql; let PROF=null; const profCheck=()=>{};   // no family profile open: the account's own shelf
eval(SRC.replace(/^let DG/m,'var DG').replace(/^const (mfq|dgErr|PARTS|SK)/gm,'var $1').replace(/^let finT/m,'var finT').replace(/^let rdAct = /m,'var rdAct = ').replace(/^const (cvNames|cvCount|edSay|edLive|bookN|ED_SAY|bookSay|covSay|ED_TYPES|normName|ED_KNOWN|edSpan|handleize|badKey|shelfBooks|shelfLast|sideOf|sideNew|sideOwe)/gm,'var $1').replace(/^let pullBlank/m,'var pullBlank')+'\n'+fs.readFileSync(__dirname+'/combine-v1.js','utf8').replace('function combineV1(','function combineOld(')+`
;globalThis.T={getDG:()=>DG,setDG:v=>{DG=v}};`);
let pass=0; const ok=(c,m)=>{assert(c,m);pass++;};
const J=x=>JSON.parse(JSON.stringify(x));

// ---- editing a logged read (day, title, volume, review): nothing lost, nothing counted twice (Dec 28 2026)
const editTests=()=>{ const src=grab(['function dayKey(','const goodDay = ','const dayName = ','function mvdNote(','function readMove(','const xpCounts = ','function xpKeep(','function confirmOwnMatch(','function readTarget(','const readName = ','function readFromEd(','function readEdit(','const stubEmpty = ']);
  const E=new Function('shelf','SNAP','snapEntry','edRange','xpCalc','fixFind','spellFind','handleize',src+'\n;return {readEdit,readMove,dayKey};');
  const hz=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const xp=S=>{ const K=(S.ach||{}).keep||{}; const L=S.log||{}; const ds=Object.keys(L).filter(d=>L[d]>0).sort(); let run=0,wk=0,pv=null; ds.forEach(d=>{const t=new Date(d+'T12:00:00');run=pv&&Math.round((t-pv)/864e5)===1?run+1:1;if(run%7===0)wk++;pv=t;}); let rd=0; Object.values(S.series).forEach(s=>rd+=(s.r||[]).length); Object.entries(S.other||{}).forEach(([k,o])=>{if(!S.series[k])rd+=(o.r||[]).length;}); return {parts:[['rd','',Math.max(rd,K.rd||0)],['day','',Math.max(ds.length,K.day||0)],['wk','',Math.max(wk,K.wk||0)]]}; };
  const on=S=>E(S,null,()=>null,()=>null,()=>xp(S),()=>null,()=>null,hz);
  const tot=S=>Object.values(S.log||{}).reduce((a,b)=>a+b,0), lines=S=>Object.values(S.rl||{}).reduce((a,l)=>a+l.length,0), revs=S=>JSON.stringify([...Object.values(S.series),...Object.values(S.other||{})].flatMap(s=>Object.values(s.vr||{}).map(r=>r.t+'|'+r.st)).sort());
  const base=()=>({series:{op:{n:'One Piece',v:[1,2,3],r:[1,2],vr:{1:{st:5,t:'wow',d:'2020-01-01'}},t:1}},other:{x_cat_gamer:{n:'Cat + Gamer',vr:{4:{st:4,t:'cute',d:'2020-01-01'}}}},log:{'2026-11-30':2,'2026-12-01':1,'2026-12-12':1,'2026-12-20':3},rl:{'2026-11-30':['op|1'],'2026-12-01':['op|2'],'2026-12-12':['x_cat_gamer|4'],'2026-12-20':['op|1','x_cat_gamer|3']}});
  const go=(day,tok,o)=>{ const S=base(), t0=tot(S), l0=lines(S), r0=revs(S), x0=xp(S).parts; const i=tok.lastIndexOf('|'), k=tok.slice(0,i), v=tok.slice(i+1), s=S.series[k]||S.other[k], rv=(s.vr||{})[v]||{}; const x=on(S).readEdit(day,tok,Object.assign({title:s.n,vol:v,day,st:rv.st||0,t:rv.t||''},o)); return {S,x,same:()=>{ ok(tot(S)===t0&&lines(S)===l0,'reads kept '+JSON.stringify(S.log)); ok(revs(S)===r0,'reviews kept'); xp(S).parts.forEach((p,j)=>ok(p[2]>=x0[j][2],'xp '+p[0])); } }; };
  { const {S,x,same}=go('2026-12-12','x_cat_gamer|4',{day:'2026-12-13'}); ok(!x.err&&S.rl['2026-12-13'][0]==='x_cat_gamer|4'&&!S.rl['2026-12-12']&&!S.log['2026-12-12'],'date moved'); same(); x.undo(); const B=base(); for(const f of ['series','other','log','rl']) assert.deepStrictEqual(S[f],B[f],'undo '+f); pass++; }
  { const {S,x,same}=go('2026-12-12','x_cat_gamer|4',{day:'2026-11-30'}); ok(!x.err&&S.log['2026-11-30']===3&&S.rl['2026-11-30'].length===2,'to another month, a day with reads'); same(); ok(S.ach.keep.day===4,'a day fewer costs no XP'); }
  { const {S,x,same}=go('2026-12-01','op|2',{vol:'3'}); ok(!x.err&&S.rl['2026-12-01'][0]==='op|3','volume'); assert.deepStrictEqual(S.series.op.r,[1,3]); same(); }
  { const {S,x,same}=go('2026-11-30','op|1',{vol:'3'}); assert.deepStrictEqual(S.series.op.r,[1,2,3]); ok(S.series.op.vr[1].t==='wow'&&/stayed with Vol 1/.test(x.msg),'read twice: tick and review stay for the other day'); same(); }
  { const {S,x,same}=go('2026-12-12','x_cat_gamer|4',{title:'one piece',vol:'3'}); ok(S.rl['2026-12-12'][0]==='op|3'&&S.series.op.r.includes(3)&&S.series.op.vr[3].t==='cute'&&S.other.x_cat_gamer,'title: moves to the shelf with its review; the title stays, Vol 3 still uses it'); same(); }
  { const {S,x,same}=go('2026-12-01','op|2',{title:'Yotsuba'}); ok(S.other.x_yotsuba.n==='Yotsuba'&&S.other.x_yotsuba.r[0]===2&&!S.series.op.r.includes(2),'title: off the shelf, still counts as read'); same(); }
  { const {S,x}=go('2026-12-12','x_cat_gamer|4',{day:'2026-12-20',vol:'3'}); ok(/already logged/.test(x.err),'same book same day refused'); const B=base(); for(const f of ['series','other','log','rl']) assert.deepStrictEqual(S[f],B[f]); pass++; }
  for(const o of [{day:''},{day:'2999-01-01'},{vol:''},{vol:'3-5'},{vol:'0'},{title:' '}]){ const {S,x}=go('2026-12-12','x_cat_gamer|4',o); ok(x.err,'refused '+JSON.stringify(o)); assert.deepStrictEqual([S.log,S.rl,S.series,S.other],[base().log,base().rl,base().series,base().other]); }
  { const {S,x,same}=go('2026-12-20','x_cat_gamer|3',{vol:'4'}); ok(!x.err&&S.other.x_cat_gamer.vr[4].t==='cute','the other volume keeps its own review'); same(); }
  { const S={series:{},log:{'2026-12-05':1},rl:{'2026-12-05':['old-book|']}}; const x=on(S).readEdit('2026-12-05','old-book|',{title:'old-book',vol:'',day:'2026-12-04',st:0,t:''}); ok(!x.err&&S.rl['2026-12-04'][0]==='old-book|'&&S.log['2026-12-04']===1,'an old read with no title or volume saved can still move'); }
  // moving there and back many times never adds or loses anything
  { const S=base(), t0=tot(S), l0=lines(S); let at='2026-12-12'; for(let i=0;i<40;i++){ const to='2026-12-'+String(2+(i*7)%25).padStart(2,'0'); if(to!==at&&!((S.rl[to]||[]).includes('x_cat_gamer|4'))){ const x=on(S).readEdit(at,'x_cat_gamer|4',{title:'Cat + Gamer',vol:'4',day:to,st:4,t:'cute'}); assert(!x.err,x.err); at=to; } } ok(tot(S)===t0&&lines(S)===l0&&xp(S).parts[0][2]===xp(base()).parts[0][2],'40 moves'); }
  // another device still has the old copy: the read is there once, in the new place, whichever side does the combining
  { const cloud=J(base()); const S=base(); on(S).readEdit('2026-12-12','x_cat_gamer|4',{title:'Cat + Gamer',vol:'4',day:'2026-12-13',st:4,t:'cute'}); on(S).readEdit('2026-12-01','op|2',{title:'One Piece',vol:'3',day:'2026-12-01',st:0,t:''}); cloud.log['2026-12-25']=1; cloud.rl['2026-12-25']=['op|9'];
    for(const m of [combine(J(S),J(cloud)),combine(J(cloud),J(S))]){ ok(!m.rl['2026-12-12']&&!m.log['2026-12-12']&&m.rl['2026-12-13'].length===1&&tot(m)===tot(base())+1&&lines(m)===lines(base())+1,'combined once'); assert.deepStrictEqual(m.series.op.r,[1,3]); assert.deepStrictEqual(m.rl['2026-12-01'],['op|3']); }
    // moved back on purpose: stays
    on(S).readEdit('2026-12-13','x_cat_gamer|4',{title:'Cat + Gamer',vol:'4',day:'2026-12-12',st:4,t:'cute'}); const m=combine(J(cloud),J(S)); ok(m.rl['2026-12-12'].length===1&&!m.rl['2026-12-13'],'moved back'); }
};
editTests();
const savingTests=(async()=>{
// 1. differential: with no removal notes, merged SERIES and the old merged fields are identical to the old code (flag off and on)
const rnd=n=>Math.floor(Math.random()*n);
const mk=()=>{const o={series:{},log:{},rl:{},other:{},goal:{},gone:{},eo:{}};for(let i=0;i<rnd(12);i++){const k='s'+rnd(14);const v=[...new Set(Array.from({length:rnd(9)},()=>rnd(20)+1))].sort((a,b)=>a-b);o.series[k]={n:'S'+k,v,t:1000+rnd(5000)};if(rnd(2))o.series[k].want=[...new Set(Array.from({length:rnd(4)},()=>rnd(20)+1))];if(rnd(3)==0)o.series[k].r=v.slice(0,rnd(3));if(rnd(4)==0)o.series[k].vr={1:{t:'x'}};if(rnd(5)==0)o.series[k].ed={omnibus:{v:[1,2],want:[3]}};}
 if(rnd(3)==0)o.gone['s'+rnd(14)]=1000+rnd(5000); if(rnd(2))o.log['2026-11-0'+rnd(9)]=rnd(5); if(rnd(2))o.rl['2026-11-0'+rnd(9)]=['a'+rnd(3)]; if(rnd(2))o.eo['s'+rnd(14)]=[rnd(9)]; if(rnd(2))o.friends={['f'+rnd(3)]:{n:1}}; return o;};
for(const flag of [null,1]){ RMFLAG=flag;
 for(let i=0;i<4000;i++){const a=mk(),b=mk();const n=combine(J(a),J(b)),o=combineOld(J(a),J(b));
  for(const f of ['series','gone','fb','msgSeen','boxIn','eo','dnf','log','rl','other','goal','friends','wst','rec','visit','recBuy']) assert.deepStrictEqual(n[f],o[f],'field '+f+' differs');}
 pass++; }
// 2. account-only extras survive "Combine both"
RMFLAG=null;
{const local={series:{a:{n:'A',v:[1],t:5}},ach:{},share:false,card:null,xpm:null,orders:null,feed:null,cm:null};
 const cloud={series:{b:{n:'B',v:[2],t:1}},ach:{sk:{got:['starlight'],n:3},chm:['2026-11'],shs:4,bgs:{'2026-11':'0101'}},card:{fr:20},xpm:{mk:'2026-11',base:50,v:2},cm:1,orders:{n:7},feed:[{t:1}],share:true};
 const m=combine(local,cloud);
 ok(m.ach.sk.got[0]==='starlight'&&m.ach.chm[0]==='2026-11'&&m.ach.shs===4,'ach kept'); ok(m.card.fr===20&&m.xpm.base===50&&m.cm===1&&m.orders.n===7&&m.feed.length===1&&m.share===false,'extras kept');
 const m2=combine({series:{},ach:{sk:{got:['neon'],n:1},shs:9,bgs:{'2026-11':'1000'}}},cloud); ok(m2.ach.sk.got.length===2&&m2.ach.shs===9&&m2.ach.bgs['2026-11']==='1101'&&m2.ach.sk.n===3,'ach merged both ways');}
acct={cid:'c1'};
// 3. removals: flag OFF -> nothing changes vs today (books come back, no notes written)
{ shelf={series:{naruto:{n:'Naruto',v:[1,2,3],want:[9],t:1}}}; rmBase=rmSnap(); shelf.series.naruto.v=[1,2]; delete shelf.series.naruto.want; rmTrack(); ok(!shelf.rmv,'no notes when off');
  const m=combine(shelfBody(),{series:{naruto:{n:'Naruto',v:[1,2,3],want:[9],t:1}}}); ok(m.series.naruto.v.length===3&&m.series.naruto.want[0]===9,'off = old behaviour'); }
// 4. removals: flag ON
RMFLAG=1;
{ shelf={series:{naruto:{n:'Naruto',v:[1,2,3],want:[9],t:1},solo:{n:'Solo',v:[1],t:1}}}; rmBase=rmSnap();
  shelf.series.naruto.v=[1,2]; delete shelf.series.naruto.want; delete shelf.series.solo; rmTrack();
  ok(shelf.rmv.naruto.v[3]&&shelf.rmv.naruto.w[9]&&shelf.rmv.solo.v[1],'notes written');
  const cloud={series:{naruto:{n:'Naruto',v:[1,2,3,4],want:[9],t:1},solo:{n:'Solo',v:[1],t:1}}};
  ok(shelf.rmo==='c1','owner stamped'); const m=combine(shelfBody(),J(cloud)); assert.deepStrictEqual(m.series.naruto.v,[1,2,4]); ok(!m.series.naruto.want&&!m.series.solo&&m.rmv.naruto.v[3],'removed stays removed, other device\'s new vol 4 kept, notes carried');
  // same result when the merge runs on the OTHER device (cloud copy carries the notes)
  const m2=combine(J(cloud),shelfBody()); assert.deepStrictEqual(m2.series.naruto.v,[1,2,4]); ok(!m2.series.solo,'symmetric');
  // re-adding beats the older removal, on either side
  applyBody(m); shelf.series.naruto.v=[1,2,3,4]; rmTrack(); ok(!shelf.rmv.naruto||!shelf.rmv.naruto.v||!shelf.rmv.naruto.v[3],'re-add clears note'); ok(shelf.rmv.naruto.a[3],'add stamp');
  const stale={series:{naruto:{n:'Naruto',v:[1,2,4],t:1}},rmv:{naruto:{v:{3:shelf.rmv.naruto.a[3]-10}}}}; const m3=combine(J(stale),shelfBody()); ok(m3.series.naruto.v.includes(3),'later re-add wins over older removal');
  // a series kept alive by reviews is not deleted when its volumes are removed
  const m4=combine({series:{x:{n:'X',v:[],rv:'great',t:1}},rmv:{x:{v:{1:99}}}},{series:{x:{n:'X',v:[1],t:1}}}); ok(m4.series.x&&m4.series.x.rv==='great'&&!m4.series.x.v.length,'review kept');
  // applyBody resets the baseline: pulling a cloud shelf must not create notes
  shelf={series:{a:{n:'A',v:[1,2,3],t:1}}}; rmBase=rmSnap(); applyBody({series:{a:{n:'A',v:[1],t:1}}}); shelf.series.a.v.push(5); rmTrack(); ok(!shelf.rmv||!shelf.rmv.a||!shelf.rmv.a.v,'no false removals after a pull'); }
// 4b. logged out: tidying a shelf writes no notes, so logging in and combining can't take books off the account
{ acct=null; shelf={series:{naruto:{n:'Naruto',v:[1],t:1}}}; rmBase=rmSnap(); delete shelf.series.naruto; rmTrack(); shelf.series.bleach={n:'Bleach',v:[2],t:2}; rmTrack(); ok(!shelf.rmv,'no notes while logged out');
  acct={cid:'c1'}; const m=combine(shelfBody(),{series:{naruto:{n:'Naruto',v:[1,2,3],t:1}}}); assert.deepStrictEqual(m.series.naruto.v,[1,2,3]); ok(m.series.bleach,'account books untouched after login merge'); }
// 4c. notes that belong to another account never leave the device
{ acct={cid:'c2'}; shelf={series:{a:{n:'A',v:[1],t:1}},rmv:{a:{v:{2:99}}},rmo:'c1'}; ok(shelfBody().rmv===null,'foreign notes not sent'); shelf.rmo='c2'; ok(shelfBody().rmv.a.v[2]===99,'own notes sent'); acct={cid:'c1'}; }
// 4d. "Remove series" takes omnibus and special editions too, stays removed after a combine, and Undo brings it all back
{ RMFLAG=1; acct={cid:'c1'}; store['mme-gk']='null'; const full={n:'Nora',v:[1,2],want:[5],r:[1],st:5,rv:'good',vr:{1:{t:'x'}},ed:{omnibus:{v:[1,2],want:[3]},deluxe:{v:[1]}},t:1000};
  const start=()=>{ shelf={series:{nora:J(full),solo:{n:'Solo',v:[1],t:1}}}; rmBase=rmSnap(); };
  const same=(s,m)=>{ const x=J(s); delete x.t; const y=J(full); delete y.t; assert.deepStrictEqual(x,y,m); pass++; };
  start(); const cloud=J(shelfBody()); let undo=removeSeries('nora'); ok(!shelf.series.nora&&shelf.series.solo,'gone from the shelf, others untouched'); ok(shelf.other.nora.rv==='good'&&shelf.other.nora.r[0]===1,'review and reads kept as before');
  ok(!combine(shelfBody(),J(cloud)).series.nora,'stays removed after a combine'); ok(!combine(J(cloud),shelfBody()).series.nora,'from the other device too');
  const pushed=J(shelfBody()); undo(); same(shelf.series.nora,'undo restores everything'); ok(!shelf.gone.nora&&!(shelf.other||{}).nora,'undo clears the stamp'); same(combine(shelfBody(),pushed).series.nora,'undo wins over the saved removal'); same(combine(J(pushed),shelfBody()).series.nora,'either way round');
  // added back later: an edition, or a single volume, survives a combine and only holds what was added
  start(); removeSeries('nora'); const p2=J(shelfBody()); edAdd('nora','Nora','omnibus',[4]); let m=combine(shelfBody(),p2); assert.deepStrictEqual(m.series.nora.ed.omnibus.v,[4]); m=combine(shelfBody(),J(cloud)); assert.deepStrictEqual(m.series.nora.ed,{omnibus:{v:[4]}}); pass++;
  start(); shelf.series.nora.t=Date.now()+9e6; removeSeries('nora'); setVols('nora',[7],'Nora'); m=combine(shelfBody(),J(cloud)); ok(m.series.nora&&m.series.nora.v.includes(7)&&!m.series.nora.ed&&!m.series.nora.v.includes(1),'re-add works even with a clock that ran ahead');
  // omnibus only, and wishlisted edition only
  for(const ed of [{omnibus:{v:[1]}},{omnibus:{v:[],want:[2]}}]){ shelf={series:{o:{n:'O',v:[],ed,t:5}}}; rmBase=rmSnap(); const c0=J(shelfBody()); const u=removeSeries('o'); ok(!shelf.series.o&&!combine(shelfBody(),c0).series.o,'edition-only series removed'); u(); assert.deepStrictEqual(shelf.series.o.ed,ed); pass++; }
  // un-ticking the last single volume still keeps a series that has editions
  start(); setVols('nora',[],'Nora'); ok(shelf.series.nora&&shelf.series.nora.ed.omnibus.v.length===2,'editions kept when single volumes are un-ticked');
  // logged out: no stamp, so logging in and combining gives the account's books back; a stamp from another account is dropped at login
  acct=null; start(); removeSeries('nora'); ok(!shelf.series.nora&&!shelf.gone,'no stamp logged out'); acct={cid:'c1'}; ok(combine(shelfBody(),J(cloud)).series.nora.ed.omnibus.v.length===2,'account books untouched after login');
  start(); removeSeries('nora'); acct={cid:'c2'}; goneMine(); ok(!shelf.gone.nora,'other account\'s stamp dropped'); acct={cid:'c1'};
  start(); removeSeries('nora'); goneMine(); ok(shelf.gone.nora,'own stamp kept');
  // no editions: exactly what the button did before
  const plain=J(full); delete plain.ed; const run=f=>{ shelf={series:{p:J(plain)}}; rmBase=rmSnap(); const u=f(); const a=J(shelf); u(); return [a,J(shelf)]; }; const strip=x=>JSON.parse(JSON.stringify(x,(k,v)=>k==='t'&&typeof v==='number'||k==='rm'||k==='gone'?undefined:v).replace(/:1[0-9]{9}\b/g,':0')); assert.deepStrictEqual(strip(run(()=>removeSeries('p'))),strip(run(()=>setVols('p',[],'P')))); pass++; }
// 4e. titles with no Latin letters: their own key, everything that pointed at the old blank key moves along, nothing else is touched (Dec 30 2026)
{ RMFLAG=1; acct={cid:'c1'}; const A='由貴香織里画集 天使禁猟区', B='魔法少女ダンデライオン'; ok(handleize(A)&&handleize(A)!==handleize(B)&&handleize(A)===handleize(' '+A+' ')&&/^n-[a-z0-9]+$/.test(handleize(A)),'own key'); ok(handleize('')===''&&handleize('Fruits Basket')==='fruits-basket'&&handleize('Pokémon')==='pokemon','other keys as before'); ok(normName(A)!==normName(B)&&normName('The Fruits Basket')==='fruitsbasket','two Japanese titles never match each other');
  const clean={series:{a:{n:'A',v:[1],t:1}},rl:{'2026-12-01':['a|1']}}; ok(keyFix(clean)===clean,'nothing to fix: same shelf back');
  const ka=handleize(A), old={series:{'':{n:A,v:[1,2],r:[1],st:5,vr:{1:{t:'x'}},t:9},'-japanese':{n:B+' (Japanese edition)',v:[3],t:9},a:{n:'A',v:[1],t:1}},eo:{'':[1,2,7],a:[1]},rl:{'2026-12-01':['|1','a|1']},log:{'2026-12-01':2},rmv:{'':{v:{7:99}}},ach:{mvd:{'2026-12-01#|1':1}}}; const o0=J(old), f=keyFix(old); assert.deepStrictEqual(old,o0); ok(!Object.keys(f.series).some(badKey)&&Object.keys(f.series).length===3,'no blank keys left');
  assert.deepStrictEqual(f.series[ka],o0.series['']); assert.deepStrictEqual(f.eo[ka],[1,2,7]); ok(f.rl['2026-12-01'].join()===ka+'|1,a|1'&&f.rmv[ka].v[7]===99&&f.ach.mvd['2026-12-01#'+ka+'|1']===1&&f.series[handleize(B)+'-japanese'],'reads, notes and edition move along');
  const m=combine(J(old),J(f)); ok(Object.keys(m.series).length===3&&m.series[ka].v.length===2,'old and fixed copies are one shelf'); ok(Object.values(m.eo).reduce((a,v)=>a+v.length,0)===4,'ever-owned (XP) not lost or doubled');
  shelf={series:{}}; applyBody(J(old)); const c0=J(shelfBody()); removeSeries(ka); ok(!shelf.series[ka]&&shelf.other[ka].st===5,'can be removed, review kept'); const back=combine(shelfBody(),J(old)); ok(!back.series[ka]&&back.other[ka].r[0]===1,'an old copy does not bring it back'); ok(!combine(J(old),shelfBody()).series[ka]&&c0.series[ka],'either way round'); }
// 4f. an older copy never takes over a newer shelf; reads, reviews and badges come along (Dec 30 2026)
{ RMFLAG=1; const N=Date.now(), D=864e5; acct={cid:'c1',fresh:1}; store['mme-cleared']='null'; pullBlank=false; const cloud={at:N,series:{a:{n:'A',v:[1,2],t:N-1e6},b:{n:'B',v:[1],r:[1],t:N-1e6}},log:{},rl:{},ach:{got:['c']},eo:{a:[1,2,3]}}, phone={series:{a:{n:'A',v:[1,2,3,4],r:[1,2],st:3,t:N-30*D},x:{n:'X',v:[1],r:[1],rv:'fine',t:N-30*D}},log:{'2026-11-29':3},rl:{'2026-11-29':['a|1','a|2','x|1']},ach:{got:['p']},other:{b:{n:'B',r:[5],rm:1}},eo:{x:[1]}};
  ok(askWhy(phone,cloud)==='older','old phone copy is asked about'); ok(askWhy({series:{z:{n:'Z',v:[1],t:N-1e5}}},cloud)===''&&askWhy({series:{}},cloud)==='','recent copy combines as before'); acct.fresh=0; ok(askWhy(phone,cloud)==='','a device that is already signed in combines its changes'); { const big={series:{}}; for(let i=0;i<150;i++) big.series['q'+i]={n:'Q'+i,v:[1],t:N-30*D}; ok(askWhy(big,cloud)==='older','but not a whole old shelf'); } acct.fresh=1;
  const k=keepAccount(J(cloud),J(phone),{reads:true}); assert.deepStrictEqual(k.series.a.v,[1,2]); ok(!k.series.x&&k.series.a.r.length===2&&k.series.a.st===3&&k.other.x.rv==='fine'&&k.series.b.r.join()==='1,5'&&k.log['2026-11-29']===3&&k.ach.got.length===2&&k.eo.a.length===3&&!k.eo.x,'account books, both copies\' reads');
  const re=Object.assign(J(cloud),{rs:N-2*D}); ok(askWhy(phone,re)==='reset','started over since'); const p2=J(phone); p2.series.y={n:'Y',v:[1],t:N-1e5}; const k2=keepAccount(re,p2,{since:re.rs}); ok(k2.series.y&&!k2.series.x&&k2.series.a.v.length===2&&!k2.other.x&&!k2.log['2026-11-29']&&k2.rs===re.rs,'only what changed after starting over'); ok(askWhy(Object.assign(J(phone),{rs:re.rs}),re)!=='reset','a copy that knows about it is fine');
  pullBlank=true; ok(askWhy(phone,null)==='blank','cleared account shelf is not refilled by itself'); store['mme-cleared']=String(N-40*D); ok(askWhy(phone,null)==='','unless the shelf was made here after clearing'); store['mme-cleared']='null'; pullBlank=false; ok(askWhy(phone,null)==='','a new account takes the device shelf'); shelf={series:{},rs:5}; ok(shelfBody().rs===5,'mark is saved'); shelf={series:{}}; ok(!('rs' in shelfBody()),'no mark, no new field'); acct={cid:'c1'}; }
// 5. save flow against a fake Shopify
RMFLAG=null;
const enc=async o=>{const b=await gzB64(JSON.stringify(o));return JSON.stringify(b)};
function server(opts={}){ const S={parts:{},dg:null,n:0,calls:[]};
  S.setShelf=async o=>{S.parts.shelf0=await enc(o);S.dg='d'+(++S.n)};
  acctGql=async(q,v)=>{ S.calls.push(q.slice(0,40)+(v?' CAS='+('compareDigest' in ((v.m||[])[0]||{})):''));
    if(opts.noField&&/compareDigest/.test(q+JSON.stringify(v||{}))) throw new Error("Field 'compareDigest' doesn't exist on type 'Metafield'");
    if(/^mutation/.test(q)){ const m0=v.m[0]; if('compareDigest' in m0){ if(opts.weird) return {metafieldsSet:{metafields:null,userErrors:[{field:['x'],message:'Something odd',code:'INVALID'}]}}; if(m0.compareDigest!==S.dg) return {metafieldsSet:{metafields:null,userErrors:[{field:['metafields','0'],message:'The resource has been updated since it was loaded.',code:opts.code||'STALE_OBJECT'}]}}; }
      v.m.forEach(m=>{S.parts[m.key]=m.value}); S.dg='d'+(++S.n); return {metafieldsSet:{metafields:v.m.map(m=>({key:m.key,compareDigest:m.key==='shelf0'?S.dg:'x'})),userErrors:[]}}; }
    if(/customer\{m0:/.test(q)) return {customer:{m0:S.parts.shelf0?{compareDigest:S.dg}:null}};
    const c={id:'gid://shopify/Customer/1',firstName:'T',emailAddress:{emailAddress:'t@t.t',marketingState:'X'}}; for(let i=0;i<8;i++){const k='shelf'+i; c['m'+i]=S.parts[k]?Object.assign({value:S.parts[k]},i===0&&/compareDigest/.test(q)?{compareDigest:S.dg}:{}):null;} return {customer:c}; };
  return S; }
const cloudShelf=async S=>{let b='';for(let i=0;i<8;i++){const v=S.parts['shelf'+i];if(!v)break;const x=JSON.parse(v);if(!x)break;b+=x;}return JSON.parse(await unGzB64(b));};
// 5a. normal: pull, change, save
{ T.setDG(true); const S=server(); await S.setShelf({series:{a:{n:'A',v:[1],t:1}}}); acct={at:'x',cid:'gid://shopify/Customer/1'}; applyBody(await acctPull()); ok(acct.dg==='d1','digest remembered');
  shelf.series.a.v=[1,2]; await acctPush(); ok((await cloudShelf(S)).series.a.v.length===2&&acct.dg===S.dg,'plain save ok + digest advanced');
  // 5b. another device saves in between -> our save is refused, merged, re-saved; nothing lost
  await S.setShelf({series:{a:{n:'A',v:[1,2],t:1},b:{n:'B',v:[7],t:2}},ach:{sk:{got:['neon']}}}); shelf.series.a.v=[1,2,3]; await acctPush(); const c=await cloudShelf(S);
  ok(c.series.b&&c.series.b.v[0]===7&&c.series.a.v.length===3&&c.ach.sk.got[0]==='neon'&&shelf.series.b,'conflict merged, both kept'); }
// 5c. unknown error code for the mismatch -> detected by re-checking the digest
{ T.setDG(true); const S=server({code:'SOMETHING_ELSE_ENTIRELY'}); S.calls.length=0; await S.setShelf({series:{a:{n:'A',v:[1],t:1}}}); acct={at:'x',cid:'gid://shopify/Customer/1'}; applyBody(await acctPull());
  await S.setShelf({series:{a:{n:'A',v:[1],t:1},z:{n:'Z',v:[4],t:2}}}); shelf.series.a.v=[1,5]; await acctPush(); const c=await cloudShelf(S); ok(c.series.z&&c.series.a.v.includes(5),'mismatch found without relying on the code'); }
// 5d. store rejects the field entirely -> falls back to today's plain save, and stays off
{ T.setDG(true); const S=server({noField:true}); await S.setShelf({series:{a:{n:'A',v:[1],t:1}}}); acct={at:'x',cid:'gid://shopify/Customer/1'}; applyBody(await acctPull()); ok(T.getDG()===false&&shelf.series.a,'pull fell back');
  shelf.series.a.v=[1,2]; await acctPush(); ok((await cloudShelf(S)).series.a.v.length===2,'plain save works'); }
{ T.setDG(true); const S=server(); await S.setShelf({series:{a:{n:'A',v:[1],t:1}}}); acct={at:'x',cid:'gid://shopify/Customer/1'}; applyBody(await acctPull()); const S2=server({noField:true}); S2.parts=S.parts; S2.dg=S.dg;
  shelf.series.a.v=[1,2,3]; await acctPush(); ok(T.getDG()===false&&(await cloudShelf(S2)).series.a.v.length===3,'push fell back mid-session'); }
// 5e. an unrelated error on the checked save -> plain save, as before
{ T.setDG(true); const S=server({weird:true}); await S.setShelf({series:{a:{n:'A',v:[1],t:1}}}); acct={at:'x',cid:'gid://shopify/Customer/1'}; applyBody(await acctPull()); shelf.series.a.v=[1,9]; await acctPush(); ok((await cloudShelf(S)).series.a.v.includes(9),'weird error -> plain save'); }
// 5f. brand-new account (nothing saved yet): first save is a plain save
{ T.setDG(true); const S=server(); acct={at:'x',cid:'gid://shopify/Customer/1'}; const p=await acctPull(); ok(p===null&&acct.dg===null,'empty account'); shelf={series:{n:{n:'N',v:[1],t:1}}}; S.calls.length=0; await acctPush(); ok(/CAS=false/.test(S.calls[0])&&(await cloudShelf(S)).series.n,'first save plain'); ok(acct.dg===S.dg,'digest learned from the first save');
  shelf.series.n.v=[1,2]; S.calls.length=0; await acctPush(); ok(/CAS=true/.test(S.calls[0]),'next save is checked'); }
// 5g. old-format cloud shelf with every field round-trips unchanged through pull -> push
{ T.setDG(true); const S=server(); const full={app:'my-manga-emporium',v:1,series:{a:{n:'A',v:[1,2.5],want:[3],r:[1],st:4,rv:'ok',vr:{1:{t:'x'}},ed:{omnibus:{v:[1]}},t:1}},log:{'2026-11-01':2},rl:{'2026-11-01':['a|1']},other:{x_1:{n:'Q'}},goal:{y:5},ach:{chm:['2026-11']},share:true,orders:{n:1},card:{fr:3},xpm:{mk:'2026-11',base:1,v:2},rec:{1:2},recBuy:{1:3},visit:{n:4},friends:{f:{}},wst:{a:1},feed:[{t:1}],gone:{z:1},fb:[{t:'hi',at:1}],msgSeen:5,boxIn:{b:1},eo:{a:[1]},dnf:[{k:'a'}],cm:1};
  await S.setShelf(full); acct={at:'x',cid:'gid://shopify/Customer/1'}; applyBody(await acctPull()); await acctPush(); const c=await cloudShelf(S); delete c.at; const want=J(full); want.rmv=null; assert.deepStrictEqual(c,want); pass++; }
// ---- 3b. editions stop at a finished series' last volume, and finishing a series is noticed (Dec 25 2026)
{ const oldShelf=shelf, oldSnap=SNAP; const seq=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i); const it=n=>seq(1,n).map(v=>[v,5,1]);
  SNAP={s:{ fb:{n:'FB',t:23,i:it(23),m:{ss:'Complete'},x:{Collector:[[1,9,0,'','','','','1-2']]}}, on:{n:'On',t:113,i:it(113),m:{ss:'Ongoing'}}, ff:{n:'FF',t:34,i:it(34),m:{ss:'Complete'},x:{Omnibus:[[12,9,0,'','','','','34-36']]}},
    db:{n:'DB',t:40,i:it(16),m:{ss:'Complete'},x:{Omnibus:[[14,9,0,'','','','','40-42']]}}, mo:{n:'Mo',t:7,i:it(18),m:{ss:'Complete'},x:{Deluxe:[[1,9,0,'','','','','1-2']]}}, rm:{n:'RM',t:8,i:it(8),m:{ss:'Complete'},x:{Collector:[[4,9,0,'','','','','8-10'],[5,9,0,'','','','','10-13']]}},
    ue:{n:'Ue',t:7,i:it(7),m:{ss:'English run ended early'}}, ev:{n:'Ev',t:24,i:it(24),m:{ss:'Complete'}}, sh:{n:'Sh',t:11,i:[],m:{ss:'Complete'}} }}; live.clear(); Object.entries(SNAP.s).forEach(([k,e])=>live.set(k,{total:e.t,items:e.i.map(x=>({vol:x[0],inv:x[2]}))}));
  const put=(k,v,ed,o={})=>{ shelf={series:{[k]:Object.assign({n:SNAP.s[k]?SNAP.s[k].n:k,v,t:1},ed?{ed}:{},o)}}; finT=null; }; const rg=(k,t,n)=>edRange(k,t,n);
  put('fb',seq(1,23),{Collector:{v:[1,2,3,4,5,6,7,8,9,12]},Deluxe:{v:[1,2]}}); let i=info('fb'); ok(i.own.length===23&&i.max===23&&i.span===23&&i.complete&&!i.gaps.length&&everDone()===1,'Fruits Basket stops at 23'); assert.deepStrictEqual(rg('fb','Collector',12),[23,23]); assert.deepStrictEqual(rg('fb','Collector',11),[21,22]); ok(edSpan([23,23])==='23'&&edSpan([1,2])==='1–2','labels');
  put('fb',[],{Collector:{v:[12],c:{12:'23-24'}}}); assert.deepStrictEqual(rg('fb','Collector',12),[23,24]); ok(info('fb').max===24,'a typed range is kept');
  put('fb',[],{Collector:{v:[8],per:3}}); assert.deepStrictEqual(rg('fb','Collector',8),[22,23]); pass++;
  put('fb',[24],{Collector:{v:[12]}}); assert.deepStrictEqual(rg('fb','Collector',12),[23,24]); pass++;                    // the reader really has a Vol 24
  put('fb',[],{Collector:{v:[12,13]}}); assert.deepStrictEqual(rg('fb','Collector',12),[23,24]); pass++;                     // a book past the end: the total isn't the end
  put('on',[],{'3-in-1':{v:[38]}}); assert.deepStrictEqual(rg('on','3-in-1',38),[112,114]); pass++;                          // ongoing: left alone
  put('ff',[],{Omnibus:{v:[12]}}); assert.deepStrictEqual(rg('ff','Omnibus',12),[34,34]); pass++;
  put('db',[],{Omnibus:{v:[14]}}); assert.deepStrictEqual(rg('db','Omnibus',14),[40,42]); pass++;                            // shop total is off: left alone
  put('mo',[],{Deluxe:{v:[4]}}); assert.deepStrictEqual(rg('mo','Deluxe',4),[7,8]); pass++;
  put('rm',[],{Collector:{v:[4]}}); assert.deepStrictEqual(rg('rm','Collector',4),[8,10]); pass++;
  put('ue',[],{'3-in-1':{v:[3]}}); assert.deepStrictEqual(rg('ue','3-in-1',3),[7,7]); pass++;
  put('ev',[],{'2-in-1':{v:seq(1,12)}}); ok(info('ev').own.length===24&&info('ev').complete,'even totals unchanged');
  { const e=SNAP.s.ev, t0=e.t, put2=r=>{ const A=shelf.ach, L=shelf.rl; put('ev',[]); shelf.series.ev.r=r; if(A) shelf.ach=A; if(L) shelf.rl=L; }; delete shelf.ach; delete shelf.rl; delete shelf.other; put2([t0]); ok(rdDone()===0,'only the last volume read: nothing'); put2(seq(1,t0)); ok(rdDone()===1&&shelf.ach.rfin.ev===t0,'every volume read, none owned: counts'); e.t=t0+1; put2([1]); ok(rdDone()===1,'once, for good'); e.t=t0; delete shelf.ach; put2(seq(2,t0)); delete shelf.ach; shelf.rl={'2026-12-01':['ev|1']}; ok(rdDone()===1,'a read on the calendar counts'); delete shelf.ach; delete shelf.rl; rdAct=true; put2(seq(1,t0)); rdDone(); put2([]); ok(rdDone()===0&&!shelf.ach.rfin.ev,'a slip is taken back'); rdAct=false; rdNew=[]; delete shelf.ach; }
  { const e=SNAP.s.ev, t0=e.t, n=e.pt, set=t=>{e.t=t;const L=live.get('ev');if(L)L.total=t;}; put('ev',seq(1,t0)); delete shelf.ach; ok(everDone()===1&&shelf.ach.fin.ev===t0,'a finished series is remembered'); set(t0+1); ok(everDone()===1&&!info('ev').complete,'a new volume: still paid, no longer complete'); shelf.series.ev.v=seq(1,t0+1); ok(everDone()===1&&info('ev').complete,'finished again: paid once');
    put('ev',seq(1,t0)); delete shelf.ach; soonN.ev=1; ok(info('ev').complete&&everDone()===1,'the new volume is only on pre-order: complete'); delete soonN.ev; delete shelf.ach; ok(everDone()===0,'never finished: nothing'); e.pt=[[t0,2000]]; shelf.series.ev.t=1e6; ok(everDone()===1,'had them all before the new one came out'); delete shelf.ach; shelf.series.ev.t=3e6; ok(everDone()===0,'only after it: not finished'); set(t0); if(n)e.pt=n; else delete e.pt; delete shelf.ach; }
  put('sh',[],{'2-in-1':{v:[6]}}); assert.deepStrictEqual(rg('sh','2-in-1',6),[11,12]); put('sh',[11],{'2-in-1':{v:[6]}}); assert.deepStrictEqual(rg('sh','2-in-1',6),[11,11]); pass++;
  put('mine',[1,2],{'2-in-1':{v:[2]}},{fin:3}); assert.deepStrictEqual(rg('mine','2-in-1',2),[3,3]); ok(info('mine').complete,'finished by the reader');
  // finishing: the last single after an edition already covered it, an ordinary last volume, an edition that finishes it, and no repeat for a duplicate or a gap
  put('fb',seq(1,22),{Collector:{v:[12]}}); ok(finState('fb')===1,'covered = finished'); setVols('fb',seq(1,23),'FB'); ok(finT&&finT.k==='fb'&&finT.again&&finT.to===2,'the single Vol 23 is noticed'); finT=null; setVols('fb',seq(1,23),'FB'); ok(!finT,'not said twice');
  put('fb',seq(1,22)); setVols('fb',seq(1,23),'FB'); ok(finT&&!finT.again,'ordinary finish'); put('fb',seq(1,22)); edAdd('fb','FB','Collector',[12]); ok(finT&&finT.to===1,'an edition finishes it');
  put('fb',seq(1,20)); setVols('fb',seq(1,20).concat(23),'FB'); ok(!finT,'a gap left is not finished'); put('fb',seq(1,22)); edAdd('fb','FB','Collector',[12],{want:true}); ok(!finT,'a wish is not a book'); const u=(put('fb',seq(1,22)),setVols('fb',seq(1,23),'FB')); u(); ok(finState('fb')===0,'undo');
  // hearts: a volume that is added comes off the wishlist; older hearts and volumes only inside an edition keep theirs; undo brings it back
  { const W=()=>shelf.series.fb.want; put('fb',[1,2,19],{Collector:{v:[12]}},{want:[19,20,21,23]}); let u=setVols('fb',[1,2,19,20],'FB'); assert.deepStrictEqual(W(),[19,21,23]); pass++; u(); assert.deepStrictEqual(W(),[19,20,21,23]); assert.deepStrictEqual(shelf.series.fb.v,[1,2,19]); pass++;
    setVols('fb',[1,2],'FB'); assert.deepStrictEqual(W(),[19,20,21,23]); pass++;                                             // taking a volume off touches no heart
    edAdd('fb','FB','Collector',[10]); assert.deepStrictEqual(W(),[19,20,21,23]); pass++;                                     // an edition holding Vol 19-20 is not the single
    put('fb',[1],null,{want:[2]}); const cloud=J(shelf); setVols('fb',[1,2],'FB'); ok(!('want' in shelf.series.fb),'last heart gone'); const m=combine({series:J(shelf.series)},cloud); ok(!(m.series.fb.want||[]).includes(2)&&m.series.fb.v.includes(2),'does not come back from the account copy'); }
  // books you own and volumes they cover are two numbers (Dec 30 2026)
  { const say=k=>[bookSay(shelf.series[k]),bookSplit(shelf.series[k]),covSay(info(k)),info(k).complete];
    put('cc',seq(1,12),{Collector:{v:seq(1,9)}},{fin:12}); assert.deepStrictEqual(say('cc'),['21 books','12 regular + 9 Collector’s','covers 12 of 12 volumes',true]); pass++;
    put('az',[],{Omnibus:{v:[1],per:4}},{fin:4}); assert.deepStrictEqual(say('az'),['1 book','1 omnibus','covers 4 of 4 volumes',true]); pass++;
    put('ev',seq(1,6).concat(seq(13,24)),{'3-in-1':{v:[3,4]}}); assert.deepStrictEqual(say('ev'),['20 books','18 regular + 2 3-in-1','covers 24 of 24 volumes',true]); pass++;           // a full set with omnibuses standing in for singles
    put('ev',seq(1,6),{'3-in-1':{v:[3]},Deluxe:{v:[1]}}); assert.deepStrictEqual(say('ev').slice(0,3),['8 books','6 regular + 1 3-in-1 + 1 deluxe','covers 9 of 24 volumes']); ok(!info('ev').complete);
    put('zz',[1,2.5],{Omnibus:{v:[],want:[2]}}); assert.deepStrictEqual(say('zz').slice(0,3),['2 books','2 regular','covers 1 volume']); put('zz',[],{Variant:{v:[1]}}); ok(say('zz')[2]===''&&bookN(shelf.series.zz)===1,'an edition not matched to volumes is still a book'); }
  // points and rank: a book is worth every volume inside, on top of the singles, and never comes off when the book leaves (Dec 30 2026)
  { const keepS=shelf; const mk=(v,ed)=>{ shelf={series:{ev:{n:'Even Three',v,ed}},eo:{ev:v.slice()},ach:{}}; }, T=()=>{ edNote(); return volsEver(); }, now=()=>shelf.series.ev?bookN(shelf.series.ev):0;
    mk([],{'3-in-1':{v:[1,2,3]}}); assert.strictEqual(T(),9); pass++; mk(seq(1,6),{'3-in-1':{v:[3]}}); assert.strictEqual(T(),9); pass++;
    mk(seq(1,3),{'3-in-1':{v:[1]}}); assert.strictEqual(T(),6); pass++; mk([],{Variant:{v:[1,2]}}); assert.strictEqual(T(),2); pass++; mk([1,2],undefined); assert.strictEqual(T(),2); pass++;
    // omnibus, sold, then its three singles: 3, still 3 with no books, then 6; the omnibus back again adds nothing
    mk([],{'3-in-1':{v:[1]}}); assert.strictEqual(T(),3); shelf.series.ev.ed={}; assert.deepStrictEqual([T(),now()],[3,0]); shelf.series.ev.v=[1,2,3]; shelf.eo.ev=[1,2,3]; assert.deepStrictEqual([T(),now()],[6,3]); shelf.series.ev.ed={'3-in-1':{v:[1]}}; assert.strictEqual(T(),6); pass++;
    delete shelf.series.ev; assert.strictEqual(T(),6); pass++; // the whole series gone
    // a range the reader typed is remembered after the book leaves; the memory survives combining two copies
    mk([],{Omnibus:{v:[1],c:{1:'1-4'}}}); T(); const A={series:{},ach:JSON.parse(JSON.stringify(shelf.ach))}; shelf.series.ev.ed={}; assert.strictEqual(T(),4); assert.deepStrictEqual(combine(A,{series:{},ach:{edo:{ev:{Omnibus:{1:null,2:'5-8'}}}}}).ach.edo,{ev:{Omnibus:{1:'1-4',2:'5-8'}}}); pass++;
    shelf=keepS; }
  // special covers: a book, never a volume (Dec 30 2026)
  { const B='Cover: Barnes & Noble',M='Cover: Books-A-Million'; put('cc',[1,2,3],{},{fin:12}); const v0=info('cc').own.length,e0=edEver(); edAdd('cc','CC',B,[1]); edAdd('cc','CC',M,[1]);
    ok(bookN(shelf.series.cc)===5&&edEver()===e0+2&&info('cc').own.length===v0,'two covers of Vol 1: two books, two points of rank, no new volume'); assert.deepStrictEqual([bookSplit(shelf.series.cc),covSay(info('cc'))],['3 regular + 2 special covers','3 of 12 volumes']); pass++;
    assert.deepStrictEqual([rg('cc',B,1),rg('cc',M,12)],[[1,1],[12,12]]); pass++;
    put('cc',seq(2,12),{[B]:{v:[1]}},{fin:12}); ok(info('cc').complete&&!info('cc').gaps.length,'owning only the special cover still is that volume');
    put('cc',[1],{[B]:{v:[1]}}); const m=combine({series:J(shelf.series)},{series:{cc:{n:'CC',v:[1],t:1,ed:{[M]:{v:[1]}}}}}); assert.deepStrictEqual(Object.keys(m.series.cc.ed).sort(),[B,M]); pass++; }
  put('zz',[1]); SNAP=null; setVols('zz',[1,2],'zz'); ok(!finT,'quiet before the shop data loads');
  shelf=oldShelf; SNAP=oldSnap; live.clear(); }
return pass;
})();

// ---- 4. shelf backup job
globalThis.window=globalThis;
const Z=n=>JSON.stringify(require('zlib').gzipSync(JSON.stringify({series:{[n]:{n,v:[1]}}})).toString('base64')), ago=d=>new Date(Date.now()-d*864e5).toISOString();
const day=new Date().getUTCDay(), today=new Date().toISOString().slice(0,10);
const C={ // fake customers
 'gid://shopify/Customer/1':{mme:{shelf0:[Z('AAA'),ago(2)],shelf1:[Z('BBB'),'x'],shelf2:['null','x']},bak:{}},                       // changed, never backed up -> copy 2 parts
 'gid://shopify/Customer/2':{mme:{shelf0:[Z('CCC'),ago(5)]},bak:{[`d${day}_at`]:JSON.stringify({at:ago(4),n:1})}}, // unchanged since slot -> skip
 'gid://shopify/Customer/3':{mme:{shelf0:[Z('DDD'),new Date().toISOString()]},bak:{[`d${day}_at`]:JSON.stringify({at:today+'T00:30:00.000Z',n:1})}},      // already copied today -> skip
 'gid://shopify/Customer/4':{mme:{shelf0:['""','x']},bak:{[`d${day}_at`]:'{"at":"2026-11-01T00:00:00.000Z","n":1}',[`d${day}_0`]:Z('OLD'),d1_0:Z('OLD2')}}, // deleted data -> purge
 'gid://shopify/Customer/5':{mme:{},bak:{}},                                                                                                           // not an app user
 'gid://shopify/Customer/6':{mme:{shelf0:[Z('EEE'),ago(2)]},bak:{[`d${day}_at`]:JSON.stringify({at:ago(4),n:3}),[`d${day}_1`]:'"x"',[`d${day}_2`]:'"y"'}}, // shorter than last week's copy
};
const P={}; // customers with family profiles: id -> {list, kid parts}
window._api=async(q,v)=>{
 if(/^query\(\$id:ID!\)\{customer\(id:\$id\)\{k1_0/.test(q)){ const p=P[v.id],o={bak:{nodes:Object.keys(C[v.id].bak).map(k=>({namespace:'mme_bak',key:k}))}}; for(const k of [1,2,3,4]){ for(const i of [0,1]) o[`k${k}_${i}`]=p.kid[`kid${k}_${i}`]||null; const b=C[v.id].bak[`k${k}_d${day}_at`]; o['b'+k]=b?{value:b}:null; } return {data:{customer:o}}; }
 if(/customers\(first/.test(q)) return {data:{customers:{pageInfo:{hasNextPage:false},nodes:Object.entries(C).map(([id,c])=>({id,m0:c.mme.shelf0?{value:c.mme.shelf0[0],updatedAt:c.mme.shelf0[1]}:null,bk:c.bak[`d${day}_at`]?{value:c.bak[`d${day}_at`]}:null,pf:P[id]?{value:JSON.stringify(P[id].list)}:null,wp:c.wiped?{updatedAt:c.wiped}:null}))}}};
 if(/customer\(id:\$id\)\{a0:/.test(q)){ const o={}; for(const m of q.matchAll(/(a\d+):metafield\(namespace:"mme_bak",key:"([^"]+)"/g)){ const b=C[v.id].bak[m[2]]; o[m[1]]=b?{value:b}:null; } return {data:{customer:o}}; }
 if(/metafields\(namespace:"mme_bak"/.test(q)) return {data:{customer:{metafields:{nodes:Object.keys(C[v.id].bak).map(k=>({namespace:'mme_bak',key:k}))}}}};
 if(/customer\(id:\$id\)\{(at0|p0):|^query\(\$ids/.test(q)){ const one=id=>{ const o={id},c=C[id]; for(const m of q.matchAll(/(\w+):metafield\(namespace:"(\w+)",key:"(\w+)"/g)){ if(m[2]==='mme_bak'){ const b=c.bak[m[3]]; o[m[1]]=b==null?null:{value:b}; } else { const x=m[3].startsWith('kid')?(P[id].kid[m[3]]||null):c.mme[m[3]]?{value:c.mme[m[3]][0],updatedAt:c.mme[m[3]][1]}:null; o[m[1]]=x; } } return o; }; return {data:v.ids?{nodes:v.ids.map(one)}:{customer:one(v.id)}}; }
 if(/^query\(\$id/.test(q)){const c=C[v.id],o={};for(let i=0;i<8;i++){const m=c.mme['shelf'+i];o['m'+i]=m?{value:m[0],type:'json'}:null;}o.old=c.bak[`d${day}_at`]?{value:c.bak[`d${day}_at`]}:null;return {data:{customer:o}};}
 if(/metafieldsDelete/.test(q)){v.m.forEach(x=>{delete C[x.ownerId].bak[x.key]});return {data:{metafieldsDelete:{userErrors:[]}}};}
 if(/metafieldsSet/.test(q)){v.m.forEach(x=>{assert(x.namespace==='mme_bak');C[x.ownerId].bak[x.key]=x.value});return {data:{metafieldsSet:{userErrors:[]}}};}
 throw new Error('unexpected '+q.slice(0,60)); };
(0,eval)(fs.readFileSync(ROOT+'tools/shelf-backup.js','utf8'));
const backupTests=async()=>{ const B=await _sbRun();
 const b1=C['gid://shopify/Customer/1'].bak; assert(b1[`d${day}_0`]===Z('AAA')&&b1[`d${day}_1`]===Z('BBB')&&!(`d${day}_2` in b1)&&JSON.parse(b1[`d${day}_at`]).n===2);
 assert(Object.keys(C['gid://shopify/Customer/4'].bak).length===0,'purged'); assert(!Object.keys(C['gid://shopify/Customer/5'].bak).length);
 const b6=C['gid://shopify/Customer/6'].bak; assert(b6[`d${day}_0`]===Z('EEE')&&b6[`d${day}_1`]==='null'&&b6[`d${day}_2`]==='null');
 assert(B.copied===2&&B.skipped===2&&B.purged===1&&B.shelves===4&&!B.err.length);
 // source shelves untouched
 assert(C['gid://shopify/Customer/1'].mme.shelf0[0]===Z('AAA'));
 const B2=await _sbRun(); assert(B2.copied===0&&B2.skipped===4,'second run same day copies nothing');
 // family profiles: each extra shelf is copied once a day, a removed one's copies go, the account's own copies are untouched
 { const id='gid://shopify/Customer/2', own=JSON.stringify(C[id].bak); P[id]={list:[{id:'1',n:'A',at:7}],kid:{kid1_0:{value:Z('KID'),updatedAt:ago(3)},kid1_1:{value:'""',updatedAt:'x'},kid2_0:{value:'""',updatedAt:'x'}}}; C[id].bak[`k2_d1_0`]=Z('GONE');
  let K=await _sbRun(); assert(K.kids===1&&K.kidsPurged===1&&!K.err.length); const b=C[id].bak; assert(b[`k1_d${day}_0`]===Z('KID')&&b[`k1_d${day}_1`]==='null'&&JSON.parse(b[`k1_d${day}_at`]).made===7&&!('k2_d1_0' in b)); for(const [k,v] of Object.entries(JSON.parse(own))) assert(b[k]===v);
  K=await _sbRun(); assert(K.kids===0,'once a day'); P[id].list=[{id:'1',n:'B',at:9}]; K=await _sbRun(); assert(K.kids===1&&JSON.parse(b[`k1_d${day}_at`]).made===9,'a new profile in the same slot starts over'); delete P[id]; }
 // "Delete my app data" (Dec 30 2026): the note it leaves decides, never the size of the shelf
 { const full=(src,h)=>{ const b={}; for(let d=0;d<7;d++){ b[`d${d}_at`]=JSON.stringify({at:src,n:1,src}); b[`d${d}_0`]=h; } return b; }, keys=id=>Object.keys(C[id].bak).length, G='gid://shopify/Customer/', old=ago(3), wipe=ago(2), later=ago(1.9), o=(day+1)%7;
  C[G+11]={mme:{shelf0:[Z('NEW'),later]},wiped:wipe,bak:full(old,Z('OLD'))};                                  // deleted, logged back in before the run
  C[G+11].bak.k1_d2_at=JSON.stringify({at:old,n:1,src:old,made:5}); C[G+11].bak.k1_d2_0=Z('KID');               // ...and had a family shelf
  C[G+12]={mme:{shelf0:[Z('TINY'),later]},bak:full(old,Z('BIG'))};                                            // started over by hand or before this fix: no note, nothing goes
  C[G+13]={mme:{shelf0:['""',wipe]},wiped:wipe,bak:{[`d${o}_at`]:JSON.stringify({at:old,n:1,src:old}),[`d${o}_0`]:Z('OLD')}};  // erased, and today's slot was never filled
  C[G+14]={mme:{shelf0:['""',wipe]},bak:{[`d${o}_at`]:JSON.stringify({at:old,n:1,src:old}),[`d${o}_0`]:Z('OLD')}};             // the same from an older app version
  C[G+15]={mme:{shelf0:['null',wipe]},bak:full(old,Z('OLD'))};                                               // unreadable or half restored: not a delete
  C[G+16]={mme:{shelf0:[Z('GZ-OF-NO-SERIES'),later]},bak:full(old,Z('OLD'))};                                   // emptied by hand
  const same=[12,15,16].map(i=>[i,JSON.stringify(Object.entries(C[G+i].bak).filter(([k])=>!k.startsWith('d'+day)))]);
  let D=await _sbRun(); assert(!D.err.length,D.err.join()); assert(D.purged===3,'purged '+D.purged);
  assert(keys(G+11)===2&&C[G+11].bak[`d${day}_0`]===Z('NEW'),'only the new shelf is left, copied in the same run'); assert(keys(G+13)===0&&keys(G+14)===0,'erased shelves lose every copy, whatever the weekday');
  for(const [i,b] of same) assert(JSON.stringify(Object.entries(C[G+i].bak).filter(([k])=>!k.startsWith('d'+day)))===b,'customer '+i+' keeps older copies'); assert(C[G+15].bak[`d${day}_0`]===Z('OLD'));
  D=await _sbRun(); assert(D.purged===0&&D.copied===0&&keys(G+11)===2,'the note stays, the new copies stay'); C[G+11].bak[`d${o}_at`]=JSON.stringify({at:later,n:1,src:ago(1)}); C[G+11].bak[`d${o}_0`]=Z('NEWER'); D=await _sbRun(); assert(D.purged===0&&keys(G+11)===4);
  C[G+11].bak[`d${o}_at`]=JSON.stringify({at:later,n:1,src:old}); D=await _sbRun(); assert(D.purged===1&&keys(G+11)===2,'a copy that was being made during the delete goes on the next run');
  C[G+11].wiped=ago(.5); C[G+11].mme.shelf0=['""',ago(.5)]; D=await _sbRun(); assert(keys(G+11)===0,'deleted a second time');
  // a family shelf removed and another one added in its place before the run
  P[G+12]={list:[{id:'1',n:'New',at:9}],kid:{kid1_0:{value:Z('N'),updatedAt:later}}}; const other=(day+2)%7; Object.assign(C[G+12].bak,{[`k1_d${other}_at`]:JSON.stringify({made:7,src:old}),[`k1_d${other}_0`]:Z('OLDKID'),[`k1_d${o}_at`]:JSON.stringify({made:9,src:later}),[`k1_d${o}_0`]:Z('N')}); D=await _sbRun(); const kb=C[G+12].bak;
  assert(!D.err.length&&!(`k1_d${other}_0` in kb)&&!(`k1_d${other}_at` in kb)&&kb[`k1_d${o}_0`]===Z('N')&&kb[`k1_d${day}_0`]===Z('N')&&kb[`d${o}_0`]===Z('BIG'),'only the removed family shelf goes'); delete P[G+12]; for(const i of [11,12,13,14,15,16]) delete C[G+i]; }
 // a week and no longer (Dec 30 2026)
 { const G='gid://shopify/Customer/', put=(b,d,at,h,src,n=1,x={})=>{ b[`d${d}_at`]=JSON.stringify({at,n,src,...x}); [].concat(h).forEach((v,i)=>{ b[`d${d}_${i}`]=v; }); }, D=k=>(day+k)%7, J=JSON.stringify, days=b=>Object.keys(b).filter(k=>/^d\d_at$/.test(k)).length;
  const N=(i,h,up)=>(C[G+i]={mme:{shelf0:[h,up]},bak:{}}).bak; let b;
  b=N(21,Z('QUIET'),ago(40)); for(let k=0;k<7;k++) put(b,k,ago(20+k),Z('QUIET'),ago(40));                                             // nobody changed it for weeks: one new copy, the seven old ones go
  b=N(22,Z('GREW'),ago(3)); put(b,D(1),ago(13),Z('SMALL'),ago(30)); put(b,D(2),ago(12),Z('SMALL'),ago(30)); put(b,day,new Date().toISOString(),Z('GREW'),ago(3));  // has a recent copy: only the old ones go
  b=N(23,Z('BUSY'),ago(.01)); for(let k=1;k<7;k++) put(b,D(k),ago(7-k),Z('BUSY'+k),ago(7-k)); put(b,day,new Date().toISOString(),Z('BUSY'),ago(.1));  // every copy inside the week: nothing happens
  b=N(24,'"not a shelf"',ago(40)); put(b,D(1),ago(20),Z('GOOD'),ago(41));                                                              // the shelf itself can't be opened: the old copy may be the only good one
  b=N(25,Z('FINE'),ago(3)); put(b,D(1),ago(20),Z('GOOD'),ago(30)); put(b,day,new Date().toISOString(),'"cut off"',ago(3));                               // the recent copy can't be opened: old one kept
  b=N(26,Z('PART-ONE'),ago(40)); const whole=JSON.parse(Z('LONG')), half=[J(whole.slice(0,20)),J(whole.slice(20))]; C[G+26].mme={shelf0:[half[0],ago(40)],shelf1:[half[1],ago(40)]}; put(b,day,ago(14),[half[0],half[1],J('x')],ago(50),3); put(b,D(3),ago(18),half,ago(40),2);   // two parts, and today's slot held a longer copy
  P[G+22]={list:[{id:'1',n:'K',at:5}],kid:{kid1_0:{value:Z('KID'),updatedAt:ago(40)}}}; Object.assign(C[G+22].bak,{[`k1_d${D(2)}_at`]:J({at:ago(12),n:1,src:ago(40),made:5}),[`k1_d${D(2)}_0`]:Z('KID'),[`k1_d${D(2)}_1`]:'null',[`k1_d${day}_at`]:J({at:ago(14),n:1,src:ago(40),made:5}),[`k1_d${day}_0`]:Z('KID'),[`k1_d${day}_1`]:'null'});
  const shelves=J(Object.values(C).map(c=>c.mme)), b24=J(C[G+24].bak), b25=J(Object.entries(C[G+25].bak).sort()), b23=J(C[G+23].bak), seen=[]; const real0=window._api; window._api=async(q,v)=>{ if(/metafieldsSet|metafieldsDelete/.test(q)) for(const x of v.m) seen.push([/Delete/.test(q)?'del':'set',x.ownerId,x.key]); return real0(q,v); };
  let W=await _sbRun(); assert(W.err.length===2&&W.err.every(e=>/old cop/.test(e)),W.err.join('|')); assert(W.renewed===3&&J(Object.values(C).map(c=>c.mme))===shelves,'renewed '+W.renewed);
  b=C[G+21].bak; assert(days(b)===1&&b[`d${day}_0`]===Z('QUIET')&&Date.now()-Date.parse(JSON.parse(b[`d${day}_at`]).at)<6e4,'quiet shelf: one fresh copy'); const q=seen.filter(x=>x[1]===G+21); assert(q.findIndex(x=>x[0]==='del')>q.findIndex(x=>x[0]==='set')&&q[0][0]==='set','copied before anything is deleted');
  b=C[G+22].bak; assert(days(b)===1&&b[`d${day}_0`]===Z('GREW')&&!(`d${D(1)}_0` in b)&&!seen.some(x=>x[1]===G+22&&x[0]==='set'&&x[2][0]==='d')); assert(b[`k1_d${day}_0`]===Z('KID')&&JSON.parse(b[`k1_d${day}_at`]).made===5&&!(`k1_d${D(2)}_at` in b),'family shelf too');
  assert(J(C[G+23].bak)===b23,'inside the week'); assert(C[G+24].bak[`d${D(1)}_0`]===Z('GOOD')&&C[G+24].bak[`d${D(1)}_at`]===JSON.parse(b24)[`d${D(1)}_at`],'unreadable shelf keeps its old copy'); assert(J(Object.entries(C[G+25].bak).sort())===b25,'unreadable new copy keeps the old one');
  b=C[G+26].bak; assert(days(b)===1&&b[`d${day}_0`]===half[0]&&b[`d${day}_1`]===half[1]&&b[`d${day}_2`]==='null'&&JSON.parse(b[`d${day}_at`]).n===2);
  delete C[G+24]; delete C[G+25]; const all=J(C); W=await _sbRun(); assert(!W.err.length&&W.expired===0&&W.renewed===0&&J(C)===all,'a second run changes nothing');
  // a copy that doesn't come back the way it was written: nothing is deleted
  b=N(27,Z('QUIET'),ago(40)); put(b,D(1),ago(20),Z('QUIET'),ago(40)); window._api=async(q,v)=>{ const r=await real0(q,v); if(/metafieldsSet/.test(q)) for(const x of v.m) if(/_0$/.test(x.key)) C[x.ownerId].bak[x.key]='"damaged"'; return r; }; W=await _sbRun(); assert(W.err.length===1&&C[G+27].bak[`d${D(1)}_0`]===Z('QUIET')); window._api=real0; delete P[G+22]; for(const i of [21,22,23,26,27]) delete C[G+i]; }
 // a permission error stops quietly
 const real=window._api; window._api=async(q,v)=>{ if(/metafieldsSet/.test(q)) throw new Error('Shopify refused: access denied'); return real(q,v); }; C['gid://shopify/Customer/1'].bak={}; const B3=await _sbRun(); assert(B3.err.length===1&&B3.fin); return 24;
};

// ---- bingo cards: 2026 cards never change, and there is no Borrowed square from January 2027 on (Megan, Dec 26 2026)
const bingoTests=()=>{ const RD=Date, src=grab(['function dayKey(','function loanOf(','function seeded(','function serMeta(']) + '\n' + grab(['const BINGO_POOL']) + '\n];\n' + grab(['function monthChal(']);
 const mkF=new Function('Date','shelf','SNAP','snapEntry','isLN','save','setTimeout',src+'\n;return monthChal();');
 const card=(y,m)=>{ class D extends RD{ constructor(...a){ if(a.length) super(...a); else super(y,m,15,12); } } return mkF(D,{series:{}},null,()=>null,()=>false,()=>{},()=>{}).sq.map(x=>x[0]); };
 const dec=card(2026,11); assert.deepStrictEqual(dec,DEC26,'December 2026 card changed');
 for(let k=0;k<24;k++){ const c=card(2027+(k/12|0),k%12); assert(c.length===25&&c[12]==='FREE ⭐'&&new Set(c).size===25&&!c.some(x=>/borrow/i.test(x)),'bad card '+k); }
 return 2; };
const DEC26=["Drama","Horror","Series of 20+ vols","Mystery","A one-shot","Vol 10 or later","A Vol 1","Started this month","Shojo","A finished series","Sports","A light novel","FREE ⭐","Spice 3+ 🌶️","Action","3 vols in one day","Seinen","Romance","Series of 3 or fewer","A final volume","Historical","Sci-Fi","Has an anime","Borrowed (library or friend)","Psychological"];

// ---- 5. app error report
const aeNow=Date.now(); let aeSaved=null;
const aeIb=er=>({value:JSON.stringify({at:1,n:3,er})});
const AEC=[{id:'1',ib:aeIb([{m:'Boom',s:'at a < at b',at:aeNow-1000,n:3,v:'v:abc',ua:'iPhone Safari 18'}])},{id:'2',ib:aeIb([{m:'Boom',s:'at a < at b',at:aeNow-5000,n:1,v:'v:abc',ua:'Android Chrome 130'},{m:'Old one',s:'',at:aeNow-20*864e5,n:9}])},{id:'3',ib:{value:'{"at":1,"n":2}'}},{id:'4',ib:null},{id:'5',ib:{value:'not json'}},{id:'6',ib:aeIb([{m:'Other',s:'x',at:aeNow-10,n:1}])}];
const aeApi=async(q,v)=>{ if(/customers\(first/.test(q)) return {data:{customers:{pageInfo:{hasNextPage:false},nodes:AEC}}}; if(/shop\{id\}/.test(q)) return {data:{shop:{id:'gid://shopify/Shop/1'}}}; if(/metafieldsSet/.test(q)){aeSaved=v.m[0];return {data:{metafieldsSet:{userErrors:[]}}};} throw new Error('unexpected'); };
const errorReportTests=async()=>{ window._api=aeApi; (0,eval)(fs.readFileSync(ROOT+'tools/app-errors.js','utf8')); const E=await _aeRun(); const val=JSON.parse(aeSaved.value); assert(aeSaved.namespace==='mme_app'&&aeSaved.key==='app_errors'); assert(E.distinct===2&&E.readers===3&&val.list[0].m==='Boom'&&val.list[0].users===2&&val.list[0].n===4&&val.list[0].ua.length===2&&val.list.length===2,'error report adds up wrong'); return 2; };

// ---- the website's "Add to shelf" button (Dec 27 2026): the link is read safely, finds the right book, and adding only ever adds
const siteAddTests=()=>{ const run=new Function('J','assert',`const STORE='',CDN='',ED_TYPES=['2-in-1','3-in-1','Omnibus','Deluxe','Collector','Box Set','Variant'];
  let shelf={series:{}}; const SNAP={s:{nora:{n:'Nora',i:[[1],[2],[9]],x:{Omnibus:[[8,0,0,'','','','70008','22-24']]}},bird:{n:'Bird',i:[]},'last-ln':{n:'Last',ln:1,i:[]}},al:{}};
  const snapPid=new Map([['90001',['nora',1]],['90009',['nora',9]],['70008',['nora',8,'Omnibus']],['80001',['bird',1]],['81001',['last-ln',1]]]),snapBar=new Map([['9780000000099',['nora',9]]]);
  const edShelfKey=k=>k,edKeyFor=b=>b.toLowerCase(),edNameFor=(k,b)=>b,edCov=k=>new Set(k==='nora'&&shelf.series.nora&&shelf.series.nora.ed?[22,23,24]:[]),baseName=n=>n.trim(),handleize=x=>x.toLowerCase().replace(/[^a-z0-9]+/g,'-'),aiResolve=(n,ln)=>({key:handleize(n)+(ln?'-ln':''),name:n+(ln?' (Light Novel)':'')});
  const edAdd=(k,n,t,v)=>{const S=shelf.series[k]=shelf.series[k]||{n,v:[]};S.ed=S.ed||{};S.ed[t]=S.ed[t]||{v:[]};const p=S.ed[t].v;S.ed[t].v=p.concat(v);return()=>{S.ed[t].v=p;};},setVols=(k,v,n)=>{const p=shelf.series[k];shelf.series[k]=Object.assign({},p||{n},{v:[...new Set(v)].sort((a,b)=>a-b)});return()=>{if(p)shelf.series[k]=p;else delete shelf.series[k];};};
  ${grab(['function padParse(','function padBooks(','function padSeries(','function padAdd('])}
  let n=0; const ok=(c,m)=>{assert(c,'site add: '+m);n++;}; const L=o=>padParse('#'+new URLSearchParams(o));
  ok(!padParse('#f=abc')&&!padParse('#add=')&&!padParse('#add=<img>'),'other links ignored');
  { const p=L({add:'90009',i:'https://evil.com/x.png',h:'//evil.com/a',b:'978000000009951999'}); ok(p.i===''&&p.h===''&&p.b==='9780000000099','only shop pictures and pages; partner barcode cut to the ISBN'); }
  shelf={series:{nora:{n:'Nora',v:[1,2],want:[9],r:[1],st:5,ed:{Omnibus:{v:[8]}}}}}; const before=J(shelf);
  { const {books}=padBooks(L({add:'90001'})); ok(books.length===1&&books[0].own,'owned volume seen'); ok(padAdd(books)===null,'nothing to add'); assert.deepStrictEqual(shelf,before); }
  { const {books}=padBooks(L({add:'70008'})); ok(books[0].ed==='Omnibus'&&books[0].own,'owned omnibus seen'); }
  ok(padBooks(L({add:'1234567',s:'Nora',v:'23.0'})).books[0].inEd,'volume inside an omnibus is flagged');
  { const {books}=padBooks(L({add:'90009'})); const u=padAdd(books); assert.deepStrictEqual(shelf.series.nora.v,[1,2,9]); assert.deepStrictEqual(shelf.series.nora.ed,before.series.nora.ed); u(); assert.deepStrictEqual(shelf,before); ok(true,'add and undo'); }
  { const r=padBooks(L({add:'80001,1111111',set:'1',t:'Bird Vol 1-11 Set'})); ok(r.books.length===11&&r.miss===0&&r.books.every(b=>b.key==='bird'),'set follows its title'); }
  ok(padBooks(L({add:'70008',set:'1',t:'Nora Omnibus Vol 22-24 Set'})).books[0].ed==='Omnibus','a set of omnibuses stays omnibuses');
  ok(padBooks(L({add:'81001',set:'1',t:'Last Light Novel Vol 1-3 Set'})).books.map(b=>b.key+b.vol).join()==='last-ln1,last-ln2,last-ln3','light novel set');
  ok(padBooks(L({add:'',set:'1',t:'Crossroad Vol 1-7 Set'})).books.map(b=>b.key+b.vol).join()==='crossroad1,crossroad2,crossroad3,crossroad4,crossroad5,crossroad6,crossroad7','a set with no book list still works');
  ok(padBooks(L({add:'1234567',s:'Nora',v:'5',l:'Japanese',b:'9780000000099'})).books[0].key==='nora-japanese','other languages keep their own entry');
  ok(padBooks(L({add:'1234567',b:'978000000009951999'})).books[0].vol===9,'partner manga by ISBN');
  ok(padBooks(L({add:'1234567',t:'Mystery'})).books.length===0,'unknown listing adds nothing');
  return n;`); return run(J,assert); };

// ---- books in another language stay out of the English series: the website copy of the shelf, and scans, orders and boxes (Dec 29 2026)
const langTests=()=>{ const F=new Function(`const shelf={series:{'servamp-german':{n:'Servamp (German edition)',v:[11]},'demon-slayer-spanish':{n:'Demon Slayer (Spanish edition)',v:[1,12]},'fruits-basket':{n:'Fruits Basket',v:[1,2]},'fruits-basket-spanish':{n:'Fruits Basket (Spanish edition)',v:[19]},'love-hina-bilingual':{n:'Love Hina (Bilingual Japanese/English edition)',v:[1]}}};
  const acct={cid:'x'},snapNorm=new Map(); const SNAP={s:{servamp:{n:'Servamp'},'demon-slayer':{n:'Demon Slayer'},'fruits-basket':{n:'Fruits Basket'},'love-hina':{n:'Love Hina'}}};
  ${grab(['const handleize = ','function langOf(','function langFromName(','function isLN(','function ints(','const normName = ','const snapKey = ','let WB = ','function wbKey(','function snapEntry(','const AL0 = ','function baseName(','function siteMirror(','function shelfKeyFor('])}
  return {siteMirror,shelfKeyFor};`)(); const m=F.siteMirror(), o=JSON.parse(m[0].value); let n=0; const ok=(c,x)=>{assert(c,'languages: '+x);n++;};
  ok(!o.owned.servamp&&o.owned['servamp-german'].v.join()==='11'&&!o.owned['demon-slayer'],'no English entry made from a foreign copy'); ok(o.owned['fruits-basket'].v.join()==='1,2'&&o.owned['fruits-basket-spanish'].v.join()==='19','both editions kept apart');
  ok(o.owned['love-hina'].v.join()==='1','bilingual stays with English'); ok(o.tb===7,'book count unchanged'); ok(F.shelfKeyFor('servamp')===null&&F.shelfKeyFor('fruits-basket')==='fruits-basket'&&F.shelfKeyFor('servamp-german')==='servamp-german','an English copy never lands on the foreign entry'); return n; };

// ---- several series at once, what's hidden from Finds, and the weekly missing-volume alert (Dec 30 2026)
const pickTests=()=>{ let n=0; const ok=(c,m)=>{assert(c,'picking: '+m);n++;}, eq=(a,b,m)=>{assert.deepStrictEqual(a,b,'picking: '+m);n++;};
  const mk=new Function('SHELF','ACCT',`let shelf=SHELF,acct=ACCT,SNAP={s:{}},shelfFilter='all',rmBase=null,saves=0,undo=null,sheet='',xpLast=null; const window={},cut=[],live=new Map(),UI2=true,ui2Sell=false,BADGES=[],esc=String,track=()=>{},renderList=()=>{},renderFinds=()=>{},syncAlerts=()=>{},closeSheet=()=>{},openSheet=h=>{sheet=h},rmOn=()=>true,feedNote=()=>{},cmOn=()=>false;
    const ls={get:()=>null,set(){}},NOEL={onclick:null}; const $=()=>NOEL; const document={addEventListener(){},querySelectorAll:()=>[],documentElement:{classList:{toggle(){},remove(){}}}};
    const snapEntry=k=>SNAP.s[k]?[k,SNAP.s[k]]:null, toast=(m,u)=>{undo=u;return m}; const save=()=>{saves++;goneFix();rmTrack();};
    ${grab(['function langOf(','function langFromName(','function dayKey(','function isLN(','function ints(','let WB = ','function baseName(','function wbKey(','function everDone(','let rdAct = ','function rdMap(','function rdDone(','function calReads(','function info(','function edCount(','const edLive = ','function edNote(','function edEver(','function volsEver(','const ED_KNOWN = ','function edKnown(','function edStop(','function edRange(','function edRaw(','function edCov(','const normName = ','function keepReviews(','function restoreReviews(','function takeOff(','function removeSeries(','function goneFix(','function rmSnap(','function rmTrack(','function xpHeld(','function xpCalc(','const wordsN = ','const xpNeed = ','const lvOf = ','var pick = null','const pickVols = ','function pickSnap(','const nSer = ','function pickDo('])}
    return {pickDo,xp:()=>xpCalc().xp,undo:()=>undo(),saves:()=>saves,removeSeries,get shelf(){return shelf}};`);
  const base=()=>{ const S={}; for(let i=0;i<60;i++) S['s'+i]={n:'Series '+i,v:[1,2,3],r:i%2?[1]:undefined,t:1000+i,...(i%5?{}:{want:[4,5],st:4,rv:'good '.repeat(25),vr:{1:{st:5,t:'x'}}}),...(i%7?{}:{ed:{Omnibus:{v:[2,3],r:[2]}},sell:[1],ln:{1:{w:'A',d:'out'}},cn:{1:{t:'n'}}}),...(i%11?{}:{ux:{sp:2}})}; return J({series:S,log:{'2026-12-01':3},rl:{'2026-12-01':['s1|1']},ach:{keep:{day:9},got:['a']}}); };
  const reads=S=>new Set([...Object.entries(S.series),...Object.entries(S.other||{})].flatMap(([k,s])=>(s.r||[]).map(v=>k+v))), clean=S=>{ S=J(S); delete S.rmv; delete S.rmo; delete S.eo; if(S.ach) delete S.ach.edo; if(S.other&&!Object.keys(S.other).length) delete S.other; if(S.gone&&!Object.keys(S.gone).length) delete S.gone; Object.values(S.series).forEach(s=>{delete s.t;delete s.hi}); return S; };
  for(const [what,cid] of [['rm','me'],['want','me'],['read','me'],['rm',null],['want',null]]){ const A=mk(base(),cid?{cid}:null), K=Object.keys(base().series).filter((k,i)=>i%3===0||i%7===0), before=clean(A.shelf), x=A.xp(), r=reads(A.shelf), s0=A.saves(); A.pickDo(what,K); const S=A.shelf;
    ok(A.saves()===s0+1,what+': one save'); ok(A.xp()>=x,what+': XP kept '+x+' -> '+A.xp()); r.forEach(t=>assert(reads(S).has(t),what+' lost the read '+t)); n++;
    ok(Object.keys(before.series).filter(k=>!K.includes(k)).every(k=>{try{assert.deepStrictEqual(clean(S).series[k],before.series[k]);return true}catch(e){return false}}),what+': the others are untouched');
    if(what==='rm') ok(K.every(k=>!S.series[k])&&K.filter(k=>before.series[k].rv).every(k=>S.other[k].rv&&S.other[k].st),'removed, reviews kept');
    if(what==='want') ok(K.every(k=>!S.series[k].v.length&&[1,2,3].every(v=>S.series[k].want.includes(v))&&(!S.series[k].ed||(S.series[k].ed.Omnibus.want.join()==='2,3'&&!S.series[k].ed.Omnibus.v.length))),'on the wishlist, omnibuses too');
    if(what==='read'){ ok(K.every(k=>[1,2,3].every(v=>S.series[k].r.includes(v))),'all read'); eq([S.log,S.rl],[before.log,before.rl],'no reading dates made up'); }
    A.undo(); eq(clean(A.shelf),before,what+': Undo puts everything back'); ok(A.xp()>=x,what+': XP after Undo'); }
  { const A=mk(base(),{cid:'me'}), x=A.xp(), u=A.removeSeries('s0'); ok(A.xp()>=x,'removing one with omnibuses costs no XP'); u(); eq(clean(A.shelf),clean(base()),'and Undo'); }
  { const S={series:{}}; for(let i=0;i<3000;i++) S.series['b'+i]={n:'Big '+i,v:Array.from({length:12},(_,j)=>j+1),t:1}; const A=mk(S,{cid:'me'}), t=Date.now(); A.pickDo('rm',Object.keys(S.series)); A.undo(); ok(Object.keys(A.shelf.series).length===3000&&Date.now()-t<8000,'3,000 series, 36,000 books in one go'); }
  /* what's hidden from Finds and the alert's switch: saved with the shelf, the later choice counts, nothing new in the save when unused */
  const plain={series:{a:{n:'A',v:[1],t:1}}}; ok(!('hid' in combine(plain,plain))&&!('gapn' in combine(plain,plain)),'nothing added when unused');
  const X=Object.assign(J(plain),{hid:{at:5,nf:{a:1},hm:{}},gapn:{off:1,at:9}}), Y=Object.assign(J(plain),{hid:{at:7,nf:{},hm:{a:[3]}},gapn:{off:0,at:2}});
  for(const c of [combine(X,Y),combine(Y,X)]) eq([c.hid,c.gapn],[Y.hid,X.gapn],'the later choice wins'); eq(combine(X,plain).hid,X.hid,'an older app copy without it loses nothing'); eq(combine(plain,X).gapn,X.gapn,'either way round');
  acct={cid:'me'}; shelf={series:{}}; applyBody(J(X)); ok(shelf.noFind.a===1&&shelf.gapn.off===1&&!sideOwe(X),'comes back with the shelf'); eq(shelfBody().hid,X.hid,'and is saved again');
  applyBody(J(plain)); ok(shelf.noFind.a===1&&sideOwe(plain),'an account copy without it keeps this device\'s'); applyBody(J(Y)); ok(!shelf.noFind&&shelf.hideMiss.a[0]===3&&shelf.gapn.off===1,'newer from the account, newer from the device');
  acct={cid:'other',fresh:1}; applyBody(J(plain)); ok(!shelf.noFind&&!shelf.hideMiss&&!shelf.gapn,'not carried into someone else\'s account'); acct=null; shelf={series:{}}; return n; };
const gapTests=async()=>{ let n=0; const ok=(c,m)=>{assert(c,'weekly alert: '+m);n++;}, eq=(a,b,m)=>{assert.deepStrictEqual(a,b,'weekly alert: '+m);n++;};
  const row=(v,p,q=1)=>[v,6.99,q,'h'+p,'','',String(p)], SN=q=>({s:{'fruits-basket':{n:'Fruits Basket',ln:0,t:23,i:[row(3,1003,q[1003]),row(7,1007,q[1007]),row(9,1009,q[1009]),row(20,1020,q[1020])],m:{age:'Teen'},x:{Omnibus:[[2,20,0,'','','','1999','4-6']]}},naruto:{n:'Naruto',ln:0,t:72,i:[row(12,2012,q[2012])],m:{age:'Teen'}},gantz:{n:'Gantz',ln:0,t:37,i:[row(2,3002,q[3002])],m:{age:'Mature'}},'spice-and-wolf-ln':{n:'Spice and Wolf',ln:1,t:24,i:[row(5,4005,q[4005])],m:{}}}});
  const none={1003:0,1007:0,1009:0,1020:0,2012:0,3002:0,4005:0}, all={1003:1,1007:1,1009:1,1020:1,2012:1,3002:1,4005:1}, base={...none,1003:1}; const gz=o=>JSON.stringify(zlib.gzipSync(Buffer.from(JSON.stringify(o))).toString('base64'));
  const fb=(o,b)=>({series:{'fruits-basket':Object.assign({n:'Fruits Basket',v:[1,2,8],t:1},o)},...b}), SH={1:fb(),2:fb({},{gapn:{off:1,at:1}}),3:fb({},{hid:{at:1,nf:{'fruits-basket':1},hm:{}}}),4:fb({want:[7]},{hid:{at:1,nf:{},hm:{'fruits-basket':[9]}}}),5:fb({v:[],want:[1]}),6:fb({sell:[1,2,8]}),7:fb({v:[1,2,3,7,8,9,20]}),8:fb({ed:{Omnibus:{v:[2],c:{2:'7-9'}}}}),
    9:{series:{'gantz':{n:'Gantz',v:[1],t:1}}},10:{series:{'gantz':{n:'Gantz',v:[1],t:1},'naruto-typed':{n:'naruto',v:[1,2],t:1},'spice-and-wolf-ln':{n:'Spice and Wolf (Light Novel)',v:[1],t:1},'fruits-basket':{n:'Fruits Basket',v:[1],t:1}}},11:{series:{'fruits-basket-spanish':{n:'Fruits Basket (Spanish edition)',v:[1],t:1}}},12:fb(),13:'broken'};
  let state=null,queue=[],asked=[],noOrders=false; window._api=async(q,v)=>{ asked.push(q); if(/gap_state/.test(q)) return {data:{shop:{id:'S',metafield:state&&{value:state}}}}; if(/push_queue/.test(q)) return {data:{shop:{id:'S',metafield:{value:JSON.stringify(queue)}}}};
    if(/metafieldsSet/.test(q)){ assert(v.m.length===1&&v.m[0].ownerId==='S'&&v.m[0].namespace==='mme_app','writes only its own shop notes'); if(v.m[0].key==='gap_state') state=v.m[0].value; else { assert(v.m[0].key==='push_queue'); queue=JSON.parse(v.m[0].value); } return {data:{metafieldsSet:{userErrors:[]}}}; }
    if(/customers\(first/.test(q)) return {data:{customers:{pageInfo:{hasNextPage:false},nodes:Object.entries(SH).map(([c,b])=>({id:'gid://shopify/Customer/'+c,m0:{value:b==='broken'?'"xx"':gz(b)},m1:{value:'""'}})).concat({id:'gid://shopify/Customer/99',m0:null})}}};
    if(/orders\(/.test(q)){ if(noOrders) throw new Error('scope'); return {data:{customer:{orders:{nodes:v.id.endsWith('/12')?[{lineItems:{nodes:[{product:{id:'gid://shopify/Product/1007'}},{product:null}]}}]:[]}}}}; } throw new Error('unexpected '+q.slice(0,80)); };
  (0,eval)(fs.readFileSync(ROOT+'tools/push-queue.js','utf8')); (0,eval)(fs.readFileSync(ROOT+'tools/gap-alerts.js','utf8')); const T0=s=>Date.parse(s), run=(q,at,who='all')=>_gaRun({html:HTML,snap:SN(q),who,now:T0(at)}); const real=Date.now; let clock=T0('2027-01-05T15:00:00Z'); Date.now=()=>clock;
  try { let R=await run(base,'2027-01-05T15:00:00Z'); ok(R.st==='first run'&&!queue.length,'first run only looks'); R=await run({...base,1007:1,1009:1},'2027-01-06T15:00:00Z'); ok(R.came===2&&R.st==='noted'&&!queue.length,'arrivals noted midweek, nobody told');
    R=await run({...all,1020:0},'2027-01-07T15:00:00Z'); ok(R.came===3&&R.waiting===5,'more arrivals'); R=await run({...all,1020:0},'2027-01-09T12:17:00Z'); ok(R.st==='noted'&&!queue.length,'Saturday 7 AM Eastern: too early'); const st0=state;
    R=await run({...all,1020:0},'2027-01-09T13:20:00Z','off'); ok(!queue.length&&/off/.test(R.st),'switched off: nobody'); R=await run({...all,1020:0},'2027-01-09T13:20:00Z',null); ok(!queue.length,'no switch in the settings: nobody');
    clock=T0('2027-01-09T13:20:00Z'); R=await run({...all,1020:0},'2027-01-09T13:20:00Z'); const HH={}; for(const c of Object.keys(SH)) HH[c]=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('mme:'+c)))].map(b=>b.toString(16).padStart(2,'0')).join(''); const Q=c=>queue.filter(x=>x.h===HH[c]);
    ok(R.st==='weekly alert'&&R.checked===12&&R.off===1&&R.err.length===1,'shelves checked '+JSON.stringify(R)); eq(Object.keys(SH).filter(c=>Q(c).length),['1','9','10','12'],'only the right readers hear');
    ok(queue.every(x=>x.k==='gaps'&&x.s===T0('2027-01-09T16:00:00Z')&&x.t.length<=80&&x.b.length<=200),'one each, 11 AM Eastern'); eq([Q(1)[0].t,Q(1)[0].b,Q(1)[0].u],['🧩 2 volumes you’re missing came in','Fruits Basket 7, 9. Tap to see them.','/#gaps=1007,1009'],'words'); eq([Q(9)[0].t,Q(9)[0].b],['🧩 A volume you’re missing came in','Tap to see it in the app.'],'a Mature title is not named');
    eq(Q(10)[0].b,'Fruits Basket 7, 9 · Naruto 12 · Spice and Wolf (Light Novel) 5 and 1 more. Tap to see them.','several series, typed names matched'); eq(Q(12)[0].b,'Fruits Basket 9. Tap to see it.','a book just bought is left out');
    const len=queue.length; R=await run({...all,1020:0},'2027-01-09T15:20:00Z'); ok(queue.length===len&&R.st==='noted','once a week'); R=await run(all,'2027-01-11T15:20:00Z'); ok(R.came===1&&queue.length===len,'next week starts over'); state=st0; queue=[]; noOrders=true; R=await run({...all,1020:0},'2027-01-09T14:00:00Z',[1,'9']); eq(R.queued,2,'only the chosen accounts, and a failed order check stops nothing');
    R=await run(none,'2027-01-12T15:00:00Z'); ok(/far fewer/.test(R.st)&&JSON.parse(state).sent==='2027-01-09','a half-empty store list is ignored'); state=null; queue=[]; await run(base,'2027-01-05T15:00:00Z'); await run({...base,1007:1},'2027-01-06T15:00:00Z'); R=await run(base,'2027-01-09T14:00:00Z'); ok(!queue.length,'sold again before Saturday: nobody hears');
    ok(!asked.some(q=>/kid[1-4]|profiles|email|mme_bak/i.test(q)),'family shelves, emails and backups never read'); } finally { Date.now=real; } return n; };
// ---- names that used to land on the wrong book (WB53, Dec 30 2026)
const wrongBookTests=()=>{ let n=0; const ok=(c,m)=>{assert(c,'wrong books: '+m);n++;};
  const F=new Function(`const shelf={series:{}}; ${grab(['const CDN = ','function snapImg(','const normName = ','const handleize = ','function langOf(','function langFromName(','function isLN(','const WB53 = ','let WB = ','const wbFile = ','const wbCover = ','function baseName(','function wbKey(','function wrongBooks('])}
    return {wrongBooks,WB53,WB:()=>WB,wbKey};`)();
  const mk=()=>{ const S={s:{},al:{}}; F.WB53.forEach(([names,from,au,to])=>{ const k=from.replace('~',''); S.s[k]=S.s[k]||{n:'Wrong '+k,ln:0,t:3,i:[[1,5,0,k,'files/'+k+'_240x.jpg','978']],m:{au:au||'Somebody'}}; if(typeof to==='string') S.s[to]=S.s[to]||{n:'Right '+to,ln:/-ln$/.test(to)?1:0,t:1,i:[],m:{au:'Right'}}; names.forEach(x=>{ S.al[x.toLowerCase().replace(/^(the|a|an)\s+/,'').replace(/[’']/g,'').replace(/[^a-z0-9]+/g,'')]=k; }); });
    S.s.phoenix={n:'Phoenix',ln:0,t:12,i:[[1,5,0,'phoenix-vol-1','files/m1_240x.jpg','9781302960179'],[4,5,0,'phoenix-vol-4','','9781591163008']],m:{au:'Stephanie Phillips'}}; S.al.pheonix='phoenix'; S.s.bloom={n:'Bloom Book',t:1,i:[],m:{}}; S.al.bloom='bloom'; return S; };
  const S=mk(); F.wrongBooks(S); let c=0; F.WB53.forEach(([names,,,to])=>names.forEach(x=>{ const q=F.wbKey('x',{n:x,v:[]}), k=S.al[q]; assert(k===(typeof to==='string'?to:to[0])&&S.s[k],'wrong books: '+x); assert(F.WB().t.get(q)===3,'wrong books: old count kept, '+x); c++; })); ok(c===54,'every typed name lands on the right book');
  ok(S.s.phoenix.m.au==='Osamu Tezuka'&&S.s.phoenix.i.length===1&&S.al.pheonix==='phoenix'&&F.WB().t.get('phoenix')===12,'Phoenix is Tezuka\'s'); ok(F.wbKey('x',{n:'Wild Honey (Yaoi) (Yaoi Manga)',v:[]})==='wildhoney'&&F.wbKey('x',{n:'Hey, Sensei (Yaoi)',v:[]})!=='heysensei','a name with (Yaoi) follows only where it was on the wrong book'); ok(S.al.bloom==='bloom'&&S.s.bloom,'other names untouched'); ok(!Object.keys(S.s).includes('frog')&&S.s.frog.m.au==='Mary Calmes','a book the shop lacks never shows in lists');
  const S2=mk(); S2.s.frog={n:'Frog',t:2,i:[],m:{au:'Mary Calmes'}}; F.wrongBooks(S2); ok(S2.s.frog.t===2&&!F.WB().t.has('frog'),'a real listing added later wins'); return n; };
// ---- "Collecting only" marks (s.co) survive a combine: the later change wins, both ways round, and nothing else about the shelf changes (Jan 1 2027)
const coN=(()=>{ let n=0; const yes=(c,m)=>{assert(c,m);n++;}; const S=(co,x)=>({series:{op:Object.assign({n:'One Piece',v:[1,2,3],r:[1],t:5},co?{co}:{},x||{})}}), M=(a,b)=>combine(J(a),J(b)).series.op;
  for(const [x,y,w] of [[{at:9,n:[2]},null,{at:9,n:[2]}],[{at:9,n:[2]},{at:12},{at:12}],[{at:9,n:[2]},{at:12,a:1},{at:12,a:1}],[{at:20,a:0,n:['3-in-1|2']},{at:12,a:1},{at:20,a:0,n:['3-in-1|2']}]]){ assert.deepStrictEqual(M(S(x),S(y)).co,w); assert.deepStrictEqual(M(S(y),S(x)).co,w); n+=2; }
  const a=M(S({at:9,a:1},{v:[1,2]}),S(null,{v:[3],r:[3]})); assert.deepStrictEqual([a.v,a.r],[[1,2,3],[1,3]]); yes(a.co.a===1,'books and reads combine as before'); yes(!('co' in M(S(),S())),'no mark, nothing added');
  const old=combineOld(J(S({at:9,n:[2]})),J(S())), ol2=combineOld(J(S()),J(S({at:9,n:[2]}))); yes(old.series.op.co.n[0]===2&&ol2.series.op.co.n[0]===2,'the first version of the app keeps the mark too'); return n; })();
// ---- a read on the calendar earns its 5 points once, whether or not the series is on the shelf (Jan 1 2027)
const calN=(()=>{ let n=0; const src=grab(['function calReads(']);
  const F=(shelf,C,o={})=>new Function('shelf','SNAP','langOf','snapEntry','edRange',src+'\n;return calReads;')(shelf,o.snap===0?null:{},k=>/-french$/.test(k),k=>(o.same||{})[k]?[o.same[k],{}]:null,(k,t,x)=>(o.ed||{})[t+x]||null)(new Map(Object.entries(C||{})));
  const S=(rl,series,other)=>({series:series||{},other:other||{},rl}), eq=(a,b,m)=>{assert.deepStrictEqual(a,b,'calendar reads: '+m);n++;};
  eq(F(S({'2026-12-01':['cat|1','cat|2'],'2026-12-02':['cat|1']},{},{cat:{n:'Cat'}})),2,'not on the shelf: each volume once, read twice or not');
  eq(F(S({'2026-12-01':['cat|1','cat|2']}),{cat:[1,2]}),0,'already ticked: nothing more'); eq(F(S({'2026-12-01':['cat|1','cat|2']}),{cat:[2]}),1,'one ticked, one not'); eq(F(S({'2026-12-01':['cat|','|1','cat|x','cat|0']})),0,'lines without a volume'); eq(F({series:{}}),0,'no calendar');
  eq(F(S({'2026-12-01':['cat|1'],'2026-12-02':['x_cat|1']}),{},{same:{x_cat:'cat',cat:'cat'}}),1,'one series under two names is one read'); eq(F(S({'2026-12-01':['x_cat|1']}),{cat:[1]},{same:{x_cat:'cat',cat:'cat'}}),0,'ticked under the other name'); eq(F(S({'2026-12-01':['cat-french|1','cat|1']})),2,'another language is another book');
  const E={cat:{n:'Cat',v:[],ed:{Omnibus:{v:[2],r:[2]}}}}; eq(F(S({'2026-12-01':['cat|4'],'2026-12-02':['cat|5','cat|9']},E),{},{ed:{Omnibus2:[4,6]}}),1,'inside an omnibus that was read: covered'); eq(F(S({'2026-12-01':['cat|4']},E)),0,'an omnibus whose volumes we don\'t know isn\'t paid twice'); return n; })();
savingTests.then(async n=>{ const m=await backupTests(); const e=await errorReportTests(); const g=bingoTests(); const w=siteAddTests()+langTests()+pickTests()+wrongBookTests()+await gapTests(); console.log('All tests passed ('+(n+m+e+g+w+coN+calN+1)+' checks).'); }).catch(e=>{ console.error('TEST FAILED:',e&&e.stack||e); process.exit(1); });
