/* The confirmation gate is the only automatic producer of invoice email. */
(function () {
  'use strict';
  const prefix = 'ns_invoice_mail_pending.', deviceKey = 'ns_invoice_mail_device';
  const $ = id => document.getElementById(id);
  const endpoint = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  const current = () => (window.getSavedQuotesRaw?.() || []).find(q => String(q.id) === String(window.currentInvoiceRecordId) && q.type === 'invoice' && !q.removed);
  function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch(e) { return null; } }
  function config() { const c=read(deviceKey);return c && endpoint.test(c.url) && /^[a-f\d]{64}$/.test(c.device) ? c : null; }
  function el(tag,text) { const n=document.createElement(tag);if(text!=null)n.textContent=text;return n; }
  function button(label,action) {
    const b=el('button',label);b.type='button';b.className='btn btn-gh';b.style.margin='4px';b.onclick=action;return b;
  }
  function note(text) { if(window.showToast)window.showToast(text,'#29435c'); }
  async function api(a,c=config()) {
    if(!c)throw Error('Connect this staff device to the office mailbox first.');
    const r=await fetch(c.url,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({...a,device:c.device})});
    if (!r.ok) throw Error('Office mail service unavailable. Try again.');
    const data=await r.json();
    if(!data.ok)throw Error(data.error || 'Office mail service unavailable.');
    return data;
  }
  let busy=false;
  async function flush() {
    if(busy || !config() || !navigator.onLine)return;
    busy=true;
    try {
      for (const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))) {
        const item=read(key);
        if (!item?.ready || item.next>Date.now())continue;
        try {
          await api({action:'queue',id:item.id,email:item.email,number:item.number});
          localStorage.removeItem(key);
        } catch(e) {
          item.error=e.message;item.next=Date.now()+60000;
          localStorage.setItem(key,JSON.stringify(item));
        }
      }
    } finally {busy=false;}
  }
  function enqueue(q,ready) {
    const key=prefix+q.id, email=String(q.customer?.email || '').trim();
    try { localStorage.setItem(key,JSON.stringify({id:q.id,number:q.quoteNum,email,ready:!!(ready && email)})); }
    catch(e) {note('Invoice saved. Email could not be queued on this device. Open Invoice email to retry.');return;}
    note(!email?'Invoice saved. Add a billing email to send the customer copy.':ready?'Invoice saved. Customer copy queued.':'Invoice saved. Connect this device under Invoice email to send a copy.');
    return flush();
  }
  document.addEventListener('click',event=>{
    if(!event.target.closest?.('#ns-inv-ok'))return;
    const at=Date.now();
    // A trusted browser click may flush microtasks between capture and onclick.
    // Read the saved invoice only after the entire confirmation handler finishes.
    setTimeout(()=>{
      const q=current();
      if(q && q.invoicedAt>=at && q.history?.some(h=>h.action==='invoiced' && h.at===q.invoicedAt))enqueue(q,!!config());
    },0);
  },true);
  function modal(title) {
    const d=el('dialog');d.style.cssText='width:min(780px,95vw);max-height:87vh;overflow:auto;padding:20px;border:1px solid #bbb;border-radius:8px;margin:auto;color:#192a3b';
    const close=button('Close',()=>d.close());close.style.float='right';d.append(close,el('h2',title));
    d.addEventListener('close',()=>d.remove(),{once:true});document.body.append(d);d.showModal();return d;
  }
  function connect(render) {
    const d=modal('Connect invoice email'), field=el('input'),msg=el('p');
    field.type='password';field.autocomplete='off';field.setAttribute('aria-label','Private device connection');
    d.append(el('p','Paste the private device connection from the Setup sheet in Norwood billing delivery history.'),field,msg,button('Connect',async()=>{
      const [url,device]=field.value.trim().split('|');
      if(!endpoint.test(url) || !/^[a-f\d]{64}$/.test(device || '')){msg.textContent='Check the connection value on the Setup sheet.';return;}
      try { await api({action:'ping'},{url,device});localStorage.setItem(deviceKey,JSON.stringify({url,device}));field.value='';d.close();render();flush(); }
      catch(e){msg.textContent=e.message;}
    }));
  }
  const when=n=>n ? new Date(n).toLocaleString('en-US',{timeZone:'America/New_York'}) : '—';
  async function preview(key,part) {
    const d=modal(part==='email'?'Email copy':'Document copy'), msg=el('p','Loading…');d.append(msg);
    try {
      const r=await api({action:'preview',key,part}),iframe=el('iframe');
      iframe.title='Archived customer copy';iframe.setAttribute('sandbox','');iframe.style.cssText='width:100%;height:62vh;border:0';iframe.srcdoc=r.html;msg.replaceWith(iframe);
    } catch(e){msg.textContent=e.message;}
  }
  function jobCard(j) {
    const b=el('section');b.style.cssText='margin:12px 0;padding:12px;border:1px solid #d4dbe1;border-radius:6px';
    b.append(el('strong',j.subject),el('p',j.state+' · '+j.to+(j.sentAt?' · '+when(j.sentAt):'')));
    if(j.error)b.append(el('p',j.error));
    if(j.sentAt)b.append(el('p','Estimated email opens: '+j.opens+' · Last: '+when(j.lastOpen)),el('p','Online document views: '+j.views+' · First: '+when(j.firstView)+' · Latest: '+when(j.lastView)),button('View sent email',()=>preview(j.key,'email')),button('View document copy',()=>preview(j.key,'document')));
    return b;
  }
  function history() {
    const q=current();if(!q){note('Open a saved invoice first.');return;}
    const d=modal('Invoice email · '+q.quoteNum),body=el('div');d.append(body);
    async function render() {
      body.replaceChildren();
      const c=q.customer || {}, pending=read(prefix+q.id);
      body.append(el('p','Billing email: '+(c.email || 'Missing')));
      if(!config()){body.append(el('p','Automatic email is off on this device.'),button('Connect this device',()=>connect(render)));return;}
      const msg=el('p','Checking delivery history…');body.append(msg);
      try {
        const norm=v=>String(v || '').toLowerCase().trim().replace(/\s+/g,' '),account=JSON.stringify([norm(c.co || c.name),norm(c.email)]);
        const r=await api({action:'status',id:q.id,account});
        msg.remove();
        if(r.job)body.append(jobCard(r.job));
        else {
          body.append(el('p',pending?.error || (pending?.ready?'Queued on this device.':'No email sent for this invoice.')));
          if(c.email)body.append(button('Send customer copy',async e=>{e.currentTarget.disabled=true;await enqueue(q,true);await render();}));
          else body.append(el('p','Add the customer’s email in the builder, save the invoice, then reopen Invoice email.'));
        }
        if(r.statements.length){body.append(el('h3','Monthly statements'));r.statements.forEach(j=>body.append(jobCard(j)));}
        body.append(el('small','Online views count when the recipient opens the document from the email link. Email opens are estimated from image requests. Opening a PDF attachment is not tracked.'));
      } catch(e){msg.textContent=e.message;}
      body.append(button('Refresh history',render));
    }
    render();
  }
  function deliveryLog() {
    const d=modal('Invoice email history'), controls=el('div'),results=el('div'),search=el('input');
    search.type='search';search.placeholder='Customer, email, invoice or status';search.setAttribute('aria-label',search.placeholder);
    let offset=0;
    async function load() {
      if(!config()){results.replaceChildren(el('p','Automatic email is off on this device.'),button('Connect this device',()=>connect(load)));return;}
      results.replaceChildren(el('p','Loading delivery history…'));
      try {
        const r=await api({action:'list',query:search.value,offset});results.replaceChildren(el('p','Automatic invoice email is on for this device.'));
        if(r.review)results.append(el('p',r.review));
        if(!r.jobs.length)results.append(el('p','No matching deliveries.'));
        r.jobs.forEach(j=>results.append(jobCard(j)));
        if(offset)results.append(button('Previous',()=>{offset-=25;load();}));
        if(offset+25<r.total)results.append(button('Next',()=>{offset+=25;load();}));
      } catch(e){results.replaceChildren(el('p',e.message));}
    }
    const run=()=>{offset=0;load();};
    controls.append(search,button('Search',run));search.onkeydown=e=>{if(e.key==='Enter')run();};
    d.append(controls,results);load();
  }
  function install() {
    const bar=$('invoice-view')?.querySelector('.no-print');
    if(bar && !$('ns-invoice-email')) {
      const b=button('Invoice email',history);b.id='ns-invoice-email';bar.append(b);
    }
    const historyBar=$('history-search')?.parentElement;
    if(historyBar && !$('ns-mail-log')){const b=button('Invoice email history',deliveryLog);b.id='ns-mail-log';historyBar.append(b);}
    const observer=new MutationObserver(()=>{
      const box=$('ns-inv-confirm');
      if(!box || box.querySelector('.ns-email-recipient'))return;
      const billing=String($('c-email')?.value || '').trim(),p=el('p',!billing?'Customer copy needs a billing email.':config()?'Customer copy will be emailed to '+billing+'.':'Invoice email is off on this device. Connect it under Invoice email.');
      p.className='ns-email-recipient';p.style.cssText='font-size:13px;margin:8px 0';box.querySelector('#ns-inv-who')?.before(p);
    });
    observer.observe(document.body,{childList:true});
    flush();window.addEventListener('online',flush);setInterval(flush,60000);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install);else install();
})();
