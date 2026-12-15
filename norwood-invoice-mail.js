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
  async function connect(render, invitation='') {
    const d=modal('Connect invoice email'), msg=el('p'), form=el('form');
    msg.setAttribute('role','status');
    const field=(title,type,autocomplete)=>{
      const label=el('label',title), input=el('input');
      input.type=type;input.autocomplete=autocomplete;input.required=true;
      input.style.cssText='display:block;width:100%;box-sizing:border-box;padding:10px;margin:6px 0 12px;font-size:16px';
      label.append(input);form.append(label);return input;
    };
    d.append(el('p','Connect this work browser once. Future invoice confirmations will email customers who have a billing email on file.'),form,msg);
    const link=field('Norwood setup link from your invitation','url','off');
    link.placeholder='Paste the link from “Connect invoice email on my browser”';
    const email=field('Approved staff email','email','email');
    const code=field('10-character code from your email','text','one-time-code');
    code.maxLength=10;code.pattern='[A-Fa-f0-9]{10}';code.spellcheck=false;
    code.parentElement.hidden=code.disabled=true;
    const submit=button('Email me a code',null);submit.type='submit';
    const reset=button('Change email or request another code',()=>{
      verify(false);msg.textContent='Allow a minute between requests.';email.focus();
    });
    reset.hidden=true;form.append(submit,reset);
    function verify(on){
      email.readOnly=link.readOnly=on;
      code.parentElement.hidden=code.disabled=reset.hidden=!on;
      submit.textContent=on?'Connect this browser':'Email me a code';
      code.value='';if(on)code.focus();
    }
    async function validated(id){
      const invalid='Use the original Norwood invitation link. Look for “Connect invoice email in your Norwood pricing tool” in your email.';
      if(!/^[\w-]{30,150}$/.test(id))throw Error(invalid);
      const url='https://script.google.com/macros/s/'+id+'/exec';
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
      if(Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')!=='047c1a84d20ea2c64ac91184ded32c2e8086c1398281b061e45d3772e0c7346f')throw Error(invalid);
      return url;
    }
    let url,address;
    invitation=invitation || read('ns_mail_invite');
    if(invitation){
      submit.disabled=true;
      try {url=await validated(invitation);link.parentElement.hidden=link.disabled=true;email.focus();
        try{localStorage.setItem("ns_mail_invite",JSON.stringify(invitation));}catch(e){}}
      catch(e){msg.textContent=e.message;}
      finally{submit.disabled=false;}
    }
    form.onsubmit=async event=>{
      event.preventDefault();if(submit.disabled)return;
      submit.disabled=reset.disabled=true;
      try {
        if(code.disabled){
          address=email.value.trim().toLowerCase();
          if(!link.disabled){
            const match=link.value.trim().match(/^https:\/\/lance087-svg\.github\.io\/norwood-tool\/connect-invoice-email\.html#([\w-]+)$/);
            url=await validated(match?.[1] || '');
          }
          msg.textContent='Requesting your code…';
          await api({action:'staffSetupRequest',email:address},{url});
          email.value=address;verify(true);
          msg.textContent='If '+address+' is approved, check your inbox for “Your Norwood browser setup code.” It expires in 10 minutes.';
        } else {
          msg.textContent='Connecting…';
          const {device}=await api({action:'staffSetupVerify',email:address,code:code.value.trim().toUpperCase()},{url});
          if(typeof device!=='string'||!/^[a-f0-9]{64}$/.test(device))throw Error('The office returned an incomplete connection.');
          await api({action:'ping'},{url,device});
          if(!d.open)return;
          localStorage.setItem(deviceKey,JSON.stringify({url,device}));
          code.value='';d.close();render();flush();
        }
      }catch(e){msg.textContent=e.message;}
      finally{submit.disabled=reset.disabled=false;}
    };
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
  function savedInvoice(id) {
    const match=q=>q && String(q.id)===String(id);
    const q=(window.getSavedQuotesRaw?.() || []).find(match) || (window.__nsCloudAll || []).find(match);
    return q && q.type==='invoice' && !q.removed ? q : null;
  }
  function paidRequest(q) {
    if(!q || q.removed || q.type!=='invoice')throw Error('Open a saved invoice first.');
    const cents=n=>Math.round(Number(n || 0)*100);
    const h=q.paymentHistory || [];
    const paid=cents(h.length?h.reduce((n,p)=>n+(p.type==='net30'?0:Number(p.amount || 0)),0):q.amountPaid);
    const credits=cents((q.returnsHistory || []).reduce((n,r)=>n+Number(r.creditAmount || 0),0));
    const total=cents(q.grand);
    if(!(total>0 && paid>0 && paid+credits>=total))throw Error('A paid copy requires a recorded payment and a zero balance. Check the payment on this invoice first.');
    const email=String(q.customer?.email || '').trim().toLowerCase();
    if(!/^[^\s@<>,;:]+@[^\s@<>,;:]+\.[^\s@<>,;:]+$/.test(email))throw Error('Add one billing email to this invoice, save it and try again.');
    return {id:q.id,number:q.quoteNum,total,email};
  }
  function paidButton(getRecord) {
    const b=button('Send Paid Copy',event=>{
      event.stopPropagation();
      const q=getRecord();
      const d=modal('Send Paid Copy'+(q?' · '+q.quoteNum:'')),body=el('div');
      body.setAttribute('aria-live','polite');d.append(body);
      async function review(){
        body.replaceChildren();
        let request;
        try {request=paidRequest(q);} catch(e){body.append(el('p',e.message));return;}
        if(!config()){
          body.append(el('p','Connect invoice email in this browser to send a paid PDF.'),button('Connect this device',()=>connect(review)));return;
        }
        body.append(el('p','Checking the saved balance and previous deliveries…'));
        try {
          const info=await api({...request,action:'paidInfo'});
          if(!d.open)return;
          body.replaceChildren(el('strong',q.customer.co || q.customer.name || 'Customer'),
            el('p','To: '+info.to),el('p','Paid in full · Payments '+info.paid+' · Balance due $0.00'));
          if(info.last){
            body.append(el('p','Previous paid copy: '+info.last.state+' · '+info.last.to+(info.last.sentAt?' · '+when(info.last.sentAt):'')));
            if(!info.last.sentAt && info.last.state!=='Cancelled'){
              body.append(el('p','Check Invoice email history before sending another copy.'));return;
            }
          }
          const msg=el('p','This sends the current paid PDF and keeps the original invoice email on file.');
          const send=button(info.last?.sentAt?'Send another paid copy':'Send paid PDF',async()=>{
            if(send.disabled)return;
            send.disabled=true;msg.textContent='Sending paid copy…';
            try {
              const {job}=await api({...request,action:'paidCopy',version:info.version,previous:info.previous});
              body.replaceChildren(jobCard(job),button('Done',()=>d.close()));
            } catch(e){
              msg.textContent=e.message+' Check delivery history before trying again.';
              send.replaceWith(button('Check delivery status',review));
            }
          });
          send.style.cssText='background:#17613e;color:white;padding:10px 16px;border-radius:5px';
          body.append(msg,send,button('Cancel',()=>d.close()));
        } catch(e) {body.replaceChildren(el('p',e.message),button('Check again',review));}
      }
      review();
    });
    b.className='btn ns-send-paid-copy';
    b.style.cssText='background:#17613e;color:white;font-size:12px;padding:7px 10px;border-radius:5px;cursor:pointer;margin:3px;white-space:nowrap';
    return b;
  }
  function installPaidRows(){
    const list=$('history-list');
    if(!list)return;
    function update(){
      for(const view of list.querySelectorAll('button[onclick]')){
        const hit=/(?:loadAndPrint|nsOpenCloudRecord)\(\s*['"]?(\d+)['"]?\s*,\s*['"]invoice['"]/.exec(view.getAttribute('onclick'));
        if(!hit || view.nextElementSibling?.classList.contains('ns-send-paid-copy'))continue;
        view.after(paidButton(()=>savedInvoice(hit[1])));
      }
    }
    new MutationObserver(update).observe(list,{childList:true,subtree:true});
    update();
  }
  function history() {
    const q=current();if(!q){note('Open a saved invoice first.');return;}
    const d=modal('Invoice email · '+q.quoteNum),body=el('div');d.append(body);
    async function render() {
      body.replaceChildren();
      const c=q.customer || {}, pending=read(prefix+q.id);
      body.append(el('p','Billing email: '+(c.email || 'Missing')),paidButton(()=>savedInvoice(q.id)));
      if(!config()){body.append(el('p','Automatic email is off on this device.'),button('Connect this device',()=>connect(render)));return;}
      const msg=el('p','Checking delivery history…');body.append(msg);
      try {
        const norm=v=>String(v || '').toLowerCase().trim().replace(/\s+/g,' '),account=JSON.stringify([norm(c.co || c.name),norm(c.email)]);
        const r=await api({action:'status',id:q.id,account});
        msg.remove();
        const copies=(await api({action:'list',query:'paid invoice '+q.quoteNum,offset:0})).jobs.filter(j=>j.key.startsWith('I-'+q.id+'-paid-'));
        if(copies.length){
          body.append(el('h3','Paid copies'));
          copies.forEach(j=>body.append(jobCard(j)));
        }
        if(r.job)body.append(jobCard(r.job));
        else if(!copies.length) {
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
        r.jobs.forEach(j=>{
          const card=jobCard(j), hit=/^I-(\d+)(?:-paid-|$)/.exec(j.key);
          if(hit)card.append(paidButton(()=>savedInvoice(hit[1])));
          results.append(card);
        });
        if(offset)results.append(button('Previous',()=>{offset-=25;load();}));
        if(offset+25<r.total)results.append(button('Next',()=>{offset+=25;load();}));
      } catch(e){results.replaceChildren(el('p',e.message));}
    }
    const run=()=>{offset=0;load();};
    controls.append(search,button('Search',run));search.onkeydown=e=>{if(e.key==='Enter')run();};
    d.append(controls,results);load();
  }
  function install() {
    const setup=window.location?.hash.match(/^#invoice-setup=([\w-]+)$/);
    if(setup){
      window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search);
      if(config())deliveryLog();else connect(deliveryLog,setup[1]);
    }
    const bar=$('invoice-view')?.querySelector('.no-print');
    if(bar && !$('ns-invoice-email')) {
      const b=button('Invoice email',history);b.id='ns-invoice-email';bar.append(b,paidButton(current));
    }
    installPaidRows();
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
