// Vendor requests. Gmail stays in Gmail. Import only reviewed tracking fields.
function vendorEscape(v){
  return String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
function vendorView(rows){
  const q=document.getElementById('vi-search')?.value.trim().toLowerCase();
  const due=document.getElementById('vi-due')?.checked;
  return rows.filter(r=>(!q||[r.product,r.customer,r.notes,...(r.vendors||[]).map(v=>v.name)].join(' ').toLowerCase().includes(q))
    &&(!due||(!['Ordered','Passed'].includes(r.status)&&Date.now()-Date.parse(r.createdDate)>=48*3600000&&r.vendors.some(v=>v.status==='Sent'))))
    .sort((a,b)=>Date.parse(b.createdDate)-Date.parse(a.createdDate));
}
function vendorLinks(r){
  let html='';
  if(r.status==='Pending'&&r.vendors.length&&Number.isSafeInteger(r.id))
    html+=' <button onclick="vendorSent('+r.id+')">Confirm sent</button>';
  for(const v of r.vendors||[]){
    if(/^[a-f0-9]{14,20}$/i.test(v.mailThread||'')) html+=' <a style="font-size:11px;color:#bde6ff;margin-left:9px" target="_blank" rel="noopener" href="https://mail.google.com/mail/#all/'+v.mailThread+'">'+vendorEscape(v.name)+' ↗</a>';
  }
  return html;
}
function vendorSent(id){
  const rows=getInquiries(), r=rows.find(x=>x.id===id);
  if(!r||r.status!=='Pending'||!confirm('Have you sent the request to all pending vendors in Gmail?'))return;
  r.vendors.forEach(v=>{if(v.status==='Pending')v.status='Sent'});
  r.status='Sent'; saveInquiries(rows); filterInquiries('all');
}
function vendorParse(input){
  return input.trim().split(/\r?\n/).map(line=>{
    const [date,product,...items]=line.trim().split('|');
    const id=Date.parse(date);
    if(!Number.isSafeInteger(id)||!product?.trim()||/[<>]/.test(product)||!items.length)throw Error('Check date, product and vendors.');
    const names=new Set();
    const vendors=items.map(item=>{
      const [name,email,thread,reply='']=item.split(',');
      if(!/^[A-Za-z0-9 .&()-]{1,60}$/.test(name)||names.has(name)||!/^[-a-z0-9._+]+@[-a-z0-9.]+\.[a-z]+$/i.test(email)||!/^([a-f0-9]{14,20})?$/i.test(thread)||!['','R'].includes(reply))throw Error('Check vendor, email, thread and reply flag for '+product);
      names.add(name);
      return {name,email,mailThread:thread,status:reply?'Replied':'Sent',price:'',leadTime:'',notes:''};
    });
    return {id,createdDate:new Date(id).toISOString(),product,qty:'',customer:'',needBy:'',notes:'',vendors,status:vendors.some(v=>v.status==='Replied')?'Replied':'Sent'};
  });
}
function vendorMerge(rows,incoming){
  const out=rows.slice();
  for(const r of incoming){
    if(out.some(x=>x.id===r.id||x.vendors?.some(v=>v.mailThread&&r.vendors.some(w=>w.mailThread===v.mailThread))||
       (x.product===r.product&&Math.abs(Date.parse(x.createdDate)-r.id)<86400000))) continue;
    out.push(r);
  }
  return out;
}
(function(){
  const $=id=>document.getElementById(id);
  const panel=document.createElement('div');
  panel.style='background:white;border:1px solid #decfae;border-radius:8px;padding:12px;margin:12px 0;font-size:13px';
  panel.innerHTML=`<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
  <input type="search" id="vi-search" placeholder="Search product, customer or vendor" style="padding:8px;width:260px">
  <label><input type="checkbox" id="vi-due"> Waiting 48+ hours</label>
  <button id="vi-clear">Clear filters</button><button id="vi-sync">Refresh log</button><span id="vi-state" role="status"></span>
  <a href="https://mail.google.com/mail/#search/in%3Asent+newer_than%3A45d+%7Bsubject%3Aprice+subject%3Aquote+subject%3ARFQ+subject%3Aavailability%7D" target="_blank" rel="noopener">Check Gmail sent mail ↗</a>
  </div><p style="color:#635737">Gmail drafts stay Pending until you confirm sending. Direct Gmail requests and replies need review.</p>
  <details><summary style="cursor:pointer;font-weight:bold">Import sent requests</summary>
  <p>One line per request. Use ISO date and time | product | vendor,email,thread ID,R without spaces around separators. Repeat the vendor section for each supplier. Leave the thread ID blank if unknown and omit ,R unless a reply was received.</p>
  <input type="file" id="vi-file" accept=".txt" aria-label="Load sent requests"><textarea id="vi-data" aria-label="Sent request rows" style="width:99%;height:100px" placeholder="2026-12-10T12:00:00Z|Door slab|Supplier,sales@example.com,"></textarea>
  <button id="vi-import">Review import</button><span id="vi-info" role="status"></span></details>`;
  $('inq-kpis').before(panel);
  $('vi-search').oninput=$('vi-due').onchange=()=>renderInquiries();
  $('vi-clear').onclick=()=>{$('vi-search').value='';$('vi-due').checked=false;filterInquiries('all')};
  // A failed initial listener can leave the SDK cache stale. A transaction
  // reads the server directly, including when the live stream is unavailable.
  let busy=false;
  async function refresh(){
    if(busy)return;
    const label=$('vi-state'), local=getInquiries();
    busy=true;label.textContent='Checking shared log…';
    try{
      const db=nsSyncDb(), ref=db.collection('ns_sync').doc('ns_inquiries');
      const rows=await db.runTransaction(async tx=>(await tx.get(ref)).data()?.data);
      if(!Array.isArray(rows))throw Error();
      const current=getInquiries();
      function canonical(x){
        if(Array.isArray(x))return x.map(canonical);
        if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));
        return x;
      }
      const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
      if(current.some(x=>!same(x,rows.find(y=>y.id===x.id)))||nsSyncApplying.ns_inquiries){
        label.textContent='Local edits differ from server. Kept this copy. Retry after saving.';return;
      }
      if(!same(current,rows)){
        if(!same(local,current)||$('inq-list').contains(document.activeElement)){
          label.textContent='New data available. Click Refresh log.';return;
        }
        localStorage.setItem('ns_inquiries',JSON.stringify(rows));
        renderInquiries();
      }
      label.textContent='Server checked '+new Date().toLocaleTimeString()+' · '+rows.length+' requests';
    }catch(e){label.textContent='Server unavailable. Showing saved copy. Retry Refresh log.'}
    finally{busy=false}
  }
  $('vi-sync').onclick=refresh;
  $('tab-inquiries').addEventListener('click',refresh);
  if($('page-inquiries').classList.contains('active'))refresh();
  $('vi-file').onchange=async function(){if(this.files[0])$('vi-data').value=await this.files[0].text();this.value=''};
  $('vi-import').onclick=async function(){
    this.disabled=true;
    const info=$('vi-info');
    try{
      const incoming=vendorParse($('vi-data').value);
      const old=getInquiries(), count=vendorMerge(old,incoming).length-old.length;
      if(!count){info.textContent=' Already tracked. Nothing added.';return}
      if(!confirm('Add '+count+' inquiries to the shared log? '+(incoming.length-count)+' duplicates skipped. Existing records stay unchanged.'))return;
      info.textContent=' Checking shared log…';
      const db=nsSyncDb(), ref=db.collection('ns_sync').doc('ns_inquiries');
      const result=await db.runTransaction(async tx=>{
        const snap=await tx.get(ref), data=snap.data()?.data;
        if(!Array.isArray(data)||old.some(x=>!data.some(y=>y.id===x.id)))throw Error('Shared log differs. Check pending saves and retry.');
        const merged=vendorMerge(data,incoming);
        if(merged.length!==data.length)tx.set(ref,{data:merged,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),device:nsDeviceLabel()},{merge:true});
        return merged.length-data.length;
      });
      $('vi-data').value='';info.textContent=' Added '+result+' inquiries to shared log.';
      $('vi-clear').click();await refresh();
    }catch(e){info.textContent=' Import error. '+e.message}
    finally{this.disabled=false}
  };
})();