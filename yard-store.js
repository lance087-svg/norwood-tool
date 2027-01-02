// A separate encrypted count log. The sharing key stays in the URL fragment.
async function yardStore(database, token) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Open the complete yard link from the office.');
  const raw = Uint8Array.from(token.match(/../g), x=>parseInt(x,16));
  const key = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
  const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),v=>v.toString(16).padStart(2,'0')).join('');
  const root = database.collection('yardCounts').doc(id);
  const log = root.collection('entries');
  const enc = new TextEncoder();
  async function pack(ref,value){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(ref.path)},key,enc.encode(JSON.stringify(value)));
    const bytes=a=>firebase.firestore.Blob.fromUint8Array(new Uint8Array(a));
    return {iv:bytes(iv),data:bytes(data),saved:firebase.firestore.FieldValue.serverTimestamp()};
  }
  async function unpack(s){
    const v=s.data();
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:v.iv.toUint8Array(),additionalData:enc.encode(s.ref.path)},key,v.data.toUint8Array())));
  }
  return {log,pack,unpack,
    async catalog(){const s=await root.get({source:'server'});return s.exists?await unpack(s):null},
    async publish(list){await root.set(await pack(root,list))},
    async save(row){
      const ref=log.doc(), pic=ref.collection('image').doc('photo');
      const {photo,...meta}=row;
      const batch=database.batch();
      if(photo)batch.set(pic,await pack(pic,photo));
      batch.set(ref,await pack(ref,{...meta,hasPhoto:!!photo}));
      await batch.commit();
    },
    async photo(ref){return unpack(await ref.collection('image').doc('photo').get())},
    watch(show,fail){
      let seq=0;
      return log.orderBy('saved','desc').onSnapshot({includeMetadataChanges:true},async snap=>{
        const n=++seq;
        if(snap.metadata.hasPendingWrites)return;
        try{
          const list=await Promise.all(snap.docs.map(async s=>({...await unpack(s),ref:s.ref,posted:s.data().posted||false})));
          if(n===seq)show(list,snap.metadata.fromCache);
        }catch(e){fail(e)}
      },fail);
    }
  };
}
function yardDate(ms){
  return new Date(ms).toLocaleDateString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric'});
}
function yardCard(row,store){
  const el=document.createElement('article');
  el.style.cssText='background:white;color:#192e41;padding:16px;border:1px solid #d6dfe3;border-radius:14px;margin:10px 0;overflow-wrap:anywhere;text-align:left';
  const line=(v,style)=>{const p=document.createElement('div');p.textContent=v;p.style.cssText=style||'';el.append(p)};
  line(row.name+' · '+row.place,'font-weight:bold;font-size:18px');
  line(row.qty+' pieces','font-size:30px;font-weight:800');
  const age=Math.round((Date.parse(yardDate(Date.now()))-Date.parse(yardDate(row.time)))/86400000);
  line('Counted '+yardDate(row.time),'font-size:22px;font-weight:bold;color:'+(age<=1?'#127051':age<=3?'#916400':age<=7?'#ae4900':'#b12235'));
  line(new Date(row.time).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'})+' ET · '+row.by+(age>7?' · Recount due':''));
  if(row.hasPhoto){
    const b=document.createElement('button');b.textContent='View photo';b.type='button';
    b.style.cssText='margin:8px 6px 0 0;min-height:44px;padding:8px;border-radius:8px;color:#174773;background:#e5eff7;border:0';
    b.onclick=async()=>{
      b.disabled=true;
      try{const src=await store.photo(row.ref);if(!/^data:image\/jpeg;base64,/.test(src))throw Error();
        const img=new Image();img.alt='Stack at count';img.style.cssText='display:block;width:100%;max-width:700px';img.src=src;b.replaceWith(img)
      }catch{b.disabled=false;b.textContent='Retry photo'}
    };el.append(b);
  }
  return el;
}