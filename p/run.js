window._go=async()=>{const V=await (await fetch('https://raw.githubusercontent.com/themagesemporium/manga-shelf/tmp-photos/p/n.json?x='+Date.now())).json();
const csrf=JSON.parse(document.querySelector('script[data-serialized-id="server-data"]').textContent).csrfToken;
const api=async(query,variables)=>(await (await fetch('/api/shopify/the-mages-emporium?operation=Q&type=mutation',{method:'POST',headers:{'content-type':'application/json',accept:'application/json','x-csrf-token':csrf},body:JSON.stringify({query,variables})})).json());
const tg={used_good:'cond-good',used_very_good:'cond-verygood',used_acceptable:'ebay-acceptable'};const out=[];
for(let i=0;i<9;i++){const p=V['p'+i],m=V['m'+i];const r=await api('mutation($p:ProductUpdateInput!,$m:[CreateMediaInput!],$i:ID!,$t:[String!]!){productUpdate(product:$p,media:$m){product{title media(first:12){nodes{id alt}}} userErrors{field message}} tagsAdd(id:$i,tags:$t){userErrors{message}}}',{p,m,i:p.id,t:['exact-copy',tg[p.metafields[0].value]]});
const d=r.data&&r.data.productUpdate;if(!d||d.userErrors.length||!d.product){out.push('ERR '+i+' '+JSON.stringify(r).slice(0,300));continue}
const N=d.product.media.nodes,E=N.filter(x=>/exact copy/.test(x.alt||''));let rr='';if(N.length>3){const q=await api('mutation($i:ID!,$v:[MoveInput!]!){productReorderMedia(id:$i,moves:$v){mediaUserErrors{message}}}',{i:p.id,v:E.map((x,j)=>({id:x.id,newPosition:String(j+1)}))});rr=JSON.stringify(q.errors||q.data.productReorderMedia.mediaUserErrors)}
out.push(d.product.title+' '+N.length+'/'+E.length+' '+rr)}return out};
