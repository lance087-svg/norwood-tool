(()=>{
  const panel=document.createElement('dialog');
  panel.style.cssText='margin:auto;border:none;border-radius:16px;background:#f4f7fa;padding:18px;color:#172d42;width:min(650px,96vw);max-height:88vh';
  panel.innerHTML=`<button style="float:right;padding:8px" id="ydClose">Close</button><h2>Yard counts</h2>
  <p style="margin:12px 0">Anyone with the crew link can view and add counts and photos. Keep a private copy to connect another office browser.</p>
  <div id="ydSetup"><button id="ydNew">Create crew link</button>
  <details><summary>Connect existing sheet</summary><input type="password" id="ydKey" placeholder="Paste full crew link"><button id="ydJoin">Connect</button></details></div>
  <div id="ydTools" hidden><button id="ydCopy">Copy crew link</button>
  <a id="ydGo" target="_blank" rel="noreferrer">Open yard screen</a>
  <button id="ydPublish">Refresh product names &amp; SKUs</button>
  <input type="search" id="ydSearch" placeholder="Find a product or rack">
  <label><input type="checkbox" id="ydHistory"> Show previous counts</label></div>
  <p role="status" id="ydStatus"></p><div id="ydRows"></div>`;
  document.body.append(panel);
  const el=n=>panel.querySelector('#yd'+n);
  panel.querySelectorAll('button,input:not([type=checkbox]),a,summary').forEach(b=>b.style.cssText+=';display:inline-block;padding:10px;margin:4px 3px;min-height:44px;font:inherit;max-width:100%;cursor:pointer');
  const status=t=>el('Status').textContent=t;
  const label=i=>[i.sku,i.description].filter(Boolean).join(' · ').slice(0,150);
  const products=()=>[...new Set(allItems.filter(i=>i.sku&&i.description).map(label))].sort();
  let stop,api,rows=[],key;
  function draw(){
    const seen=new Set(),items=[];
    for(const row of rows){
      const k=JSON.stringify([row.name,row.place]).toLowerCase(),old=seen.has(k);
      seen.add(k);
      if((old&&!el('History').checked)||!k.includes(el('Search').value.toLowerCase()))continue;
      const card=yardCard(row,api);
      if(row.posted)card.append(' Applied to inventory');
      else if(!old){
        const b=document.createElement('button');b.textContent='Review stock update';b.style.cssText='padding:10px;min-height:44px';
        b.onclick=()=>review(row).catch(e=>alert('Stock unchanged. '+e.message));card.append(b);
      }
      items.push(card);
    }
    el('Rows').replaceChildren(...items);
    if(!items.length)el('Rows').textContent='No matching counts yet.';
  }
  async function review(row){
    const by=currentUser();
    if(!by)return alert('Close this window and select Acting as first.');
    const match=allItems.find(i=>label(i)===row.name);
    const sku=prompt('Exact inventory SKU for '+row.name+' (whole stock only)',match?.sku||'')?.trim();
    if(!sku)return;
    const item=allItems.find(i=>i.sku===sku);
    if(!item||!Number.isSafeInteger(row.qty)||row.qty<0||row.qty>999999)throw Error('Check the SKU and total.');
    const ref=db.collection('norwood').doc(item.id||sku);
    const check=d=>{
      if(!d||d.removed||d.sku!==sku||d.description!==item.description||d.qoh!==item.qoh||d.updatedAt?.toMillis?.()>row.time||d.lastCountedAt?.toMillis?.()>=row.time)throw Error('Stock changed or already counted. Refresh inventory and recount.');
    };
    check((await ref.get({source:'server'})).data());
    if(!confirm(row.name+' · '+row.place+' · '+yardDate(row.time)+'\nReplace ALL stock for '+label(item)+' from '+(item.qoh??0)+' to '+row.qty+'? Only continue if this covers every rack and no stock has moved.'))return;
    await db.runTransaction(async tx=>{
      const current=await tx.get(ref),entry=await tx.get(row.ref);
      check(current.data());
      if(!entry.exists||entry.data().posted||JSON.stringify(await api.unpack(entry))!==JSON.stringify(Object.fromEntries(Object.entries(row).filter(([k])=>!['ref','posted'].includes(k)))))throw Error('Entry changed. Reopen counts.');
      tx.update(ref,{qoh:row.qty,lastCountedAt:firebase.firestore.Timestamp.fromMillis(row.time),...stampFields('Yard count '+row.qty+' · '+row.ref.id,by,new Date().toISOString())});
      tx.update(row.ref,{posted:true});
    });
    loadInventory();
  }
  el('Search').oninput=el('History').onchange=draw;
  const url=k=>new URL('yard.html#'+k,location.href).href;
  async function connect(k,create=false){
    if(!firebaseReady||!db)throw Error('Wait for inventory to connect.');
    const candidate=await yardStore(db,k);
    if(create)await candidate.publish(products());
    if(!await candidate.catalog())throw Error('Sheet not found. Check your link.');
    localStorage.setItem('nsYardSheet',k);key=k;api=candidate;
    el('Setup').hidden=true;el('Tools').hidden=false;el('Go').href=url(k);
    stop?.();
    stop=api.watch((list,cache)=>{rows=list;draw();status(cache?'Waiting for server…':'Last physical counts · Jacksonville time')},e=>status('Cannot read counts. '+e.message));
  }
  function attempt(fn){return async e=>{
    const b=e.currentTarget;b.disabled=true;
    try{await fn()}catch(err){status(err.message)}finally{b.disabled=false}
  }}
  el('New').onclick=attempt(async()=>{
    if(!confirm('Start a new sheet with '+products().length+' product names and SKUs? If another office computer already has a sheet, connect its link instead.'))return;
    await connect(Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join(''),true);
  });
  el('Join').onclick=attempt(async()=>{const k=el('Key').value.trim().split('#').pop();el('Key').value='';await connect(k)});
  el('Copy').onclick=attempt(async()=>{try{await navigator.clipboard.writeText(url(key));status('Crew link copied.')}catch{prompt('Copy crew link',url(key))}});
  el('Publish').onclick=attempt(async()=>{const list=products();if(list.length&&confirm('Share '+list.length+' current product names and SKUs on this sheet?')){await api.publish(list);status('Product list refreshed. Reopen the crew link to update suggestions.')}});
  el('Close').onclick=()=>panel.close();
  panel.onclose=()=>stop?.();
  document.getElementById('yardOpen').onclick=attempt(async()=>{
    panel.showModal();status('');const saved=localStorage.getItem('nsYardSheet');if(saved)await connect(saved);
  });
})();