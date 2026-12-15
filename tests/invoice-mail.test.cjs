const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const src=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
function fixture(){
  const ctx=vm.createContext({Intl,Date,console});
  vm.runInContext(src('billing-service/Model.gs')+'\n'+src('billing-service/Invoice.gs')+'\n'+src('billing-service/Service.gs'),ctx);
  return ctx;
}
const customer={name:'Sample contact',co:'Example Homes',email:'buyer@example.test'};
function invoice(id,date,extra={}){
  return {id,type:'invoice',quoteNum:'INV-'+id,date,customer,grand:107.5,sub:100,tax:7.5,
    lines:[{item:'Primed door',description:'6-panel',qty:2,retail:50,cost:29.17,profit:20.83,doorSpec:{hand:'RH'}}],...extra};
}
test('invoice shows customer prices, paid and partial balances, tax and credit',()=>{
  const c=fixture(),q=invoice(1,'2026-12-01',{paymentHistory:[{amount:50},{type:'net30',amount:1000}],returnsHistory:[{creditAmount:7.5}]});
  const s=c.snapshot_(q);assert.equal(s.balance,5000);assert.equal(s.paid,5000);assert.equal(s.credits,750);
  const html=c.invoiceBody_(s);assert.match(html,/Primed door/);assert.match(html,/Hand RH/);assert.doesNotMatch(html,/29\.17|20\.83|profit|cost/i);
  q.paymentHistory=[{amount:100}];assert.equal(c.status_(c.snapshot_(q)),'Paid in full');
  assert.equal(c.snapshot_(invoice(2,'2026-12-01',{amountPaid:25})).balance,8250);
});
test('December statement handles Eastern cutoff, prior balances, later payments and separate customers',()=>{
  const c=fixture(),q=(id,date,x={})=>invoice(id,date,x);
  const a=[q(1,'2026-12-01',{amountPaid:107.5}),q(2,'2026-11-01'),q(3,'2026-10-01',{amountPaid:107.5}),q(4,'2026-11-03',{paymentHistory:[{date:'2026-12-08',amount:107.5}]}),
    q(5,'2026-12-20',{paymentHistory:[{date:'2027-01-02',amount:107.5}]}),q(6,'2027-01-01'),q(7,'2026-12-01',{removed:true}),
    q(8,'2026-12-01',{customer:{...customer,co:'Different customer'}}),q(9,'2026-12-01',{customer:{...customer,email:'missing'}}),q(10,'2026-12-15',{type:'quote'})];
  const r=c.statementGroups_(a,'2026-12'),list=r.groups.get(c.account_(a[0]));
  assert.deepEqual(Array.from(list,i=>i.id),['2','4','1','5']);assert.equal(list.reduce((n,i)=>n+i.balance,0),21500);
  assert.equal(r.groups.size,2);assert.deepEqual(Array.from(r.missing),['INV-9']);
  assert.equal(c.day_('2027-01-01T03:00:00Z'),'2026-12-31');assert.equal(c.previousMonth_('2027-01-01'),'2026-12');
  const html=c.statementHtml_('2026-12',list);assert.match(html,/Month-end balance \$215\.00/);assert.match(html,/Invoice copies/);
});
test('documents escape user input and reject multiple recipient addresses',()=>{
  const c=fixture();const q=invoice(1,'2026-12-01',{customer:{...customer,name:'<img src=x>'}});
  assert.match(c.invoiceBody_(c.snapshot_(q)),/&lt;img src=x&gt;/);
  assert.equal(c.recipient_('one@example.org,two@example.org'),'');
});
test('Gmail draft retries do not send a second copy and email opens are distinct from online views',()=>{
  const c=fixture(),store=new Map(),drafts=new Map(),sent=[],q=invoice(110,'2026-12-10');
  const props={url:'https://example.test/exec',staff:'a'.repeat(64),sign:'unit test secret'};
  c.PropertiesService={getScriptProperties:()=>({getProperty:k=>props[k]})};
  c.Utilities={getUuid:()=>crypto.randomUUID(),base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),computeHmacSha256Signature:(m,k)=>crypto.createHmac('sha256',k).update(m).digest(),newBlob:()=>({getAs:()=>({setName:()=>({})})})};
  c.lock_=fn=>fn();c.ledger_=()=>({getLastRow:()=>1});c.get_=(_,k)=>store.has(k)?structuredClone(store.get(k)):null;c.put_=(_,j)=>store.set(j.key,structuredClone(j));
  c.invoice_=()=>q;c.fileHtml_=()=>'<p>Original customer copy</p>';
  c.GmailApp={createDraft:(to,subject,body)=>{const id='draft-1';drafts.set(id,{send:()=>{drafts.delete(id);sent.push(body);return {getId:()=>'mail1',getDate:()=>new Date()}}});return {getId:()=>id}},
    getDraft:id=>drafts.get(id),search:()=>[{getMessages:()=>[{getSubject:()=>'Norwood Supply invoice INV-110',getPlainBody:()=>sent[0],getId:()=>'mail1',getDate:()=>new Date()}]}]};
  c.MailApp={getRemainingDailyQuota:()=>100};c.Session={getEffectiveUser:()=>({getEmail:()=>'office@norwoodsupply.com'})};
  c.ContentService={MimeType:{XML:'xml',JSON:'json'},createTextOutput:text=>({setMimeType:()=>text})};
  const j={key:'I-110',to:customer.email,number:q.quoteNum,subject:'Norwood Supply invoice INV-110',summary:'Balance due $107.50',state:'Queued',opens:0,views:0};
  store.set(j.key,j);c.dispatchOne_(j.key);c.dispatchOne_(j.key);assert.equal(sent.length,1);
  const lost=store.get(j.key);lost.sentAt=0;lost.state='Retry pending';store.set(j.key,lost);
  c.dispatchOne_(j.key);assert.equal(sent.length,1);assert.equal(store.get(j.key).state,'Sent');
  const view=c.token_(j.key,'view'),open=c.token_(j.key,'open'),session=crypto.randomUUID();
  assert.throws(()=>c.recordView(open,session));assert.throws(()=>c.recordView(view.replace('110','111'),session));
  c.doGet({parameter:{o:open}});assert.equal(store.get(j.key).opens,1);assert.equal(store.get(j.key).views,0);
  c.recordView(view,session);c.recordView(view,session);c.recordView(view,crypto.randomUUID());assert.equal(store.get(j.key).views,2);
  assert.ok(store.get(j.key).firstView<=store.get(j.key).lastView);
  const preview=JSON.parse(c.doPost({postData:{contents:JSON.stringify({device:'a'.repeat(64),action:'preview',key:j.key,part:'email'})}}));
  assert.ok(preview.ok);assert.doesNotMatch(preview.html,/\?o=|\?v=/);assert.equal(store.get(j.key).views,2);
  assert.equal(JSON.parse(c.doPost({postData:{contents:'{"action":"preview"}'}})).ok,false);
});
test('confirmation, cancellation and reopening use different front-end paths',async()=>{
  const event={},storage={},microtasks=[],now=Date.now();
  const localStorage={getItem:k=>storage[k] || null,setItem:(k,v)=>storage[k]=v,removeItem:k=>delete storage[k]};
  const q=invoice(11,'2026-12-10',{invoicedAt:now,history:[{action:'invoiced',at:now}]});
  const d={readyState:'loading',addEventListener:(n,f)=>event[n]=f};
  const ctx={document:d,window:{currentInvoiceRecordId:11,getSavedQuotesRaw:()=>[q]},navigator:{onLine:false},Date:{now:()=>now},localStorage,setTimeout:f=>microtasks.push(f)};
  vm.runInNewContext(src('norwood-invoice-mail.js'),ctx);
  function click(id){event.click({target:{closest:selector=>selector===id}});microtasks.splice(0).forEach(fn=>fn());}
  click('#ns-inv-cancel');click('#invoice-view');assert.deepEqual(Object.keys(storage),[]);
  click('#ns-inv-ok');assert.equal(JSON.parse(storage['ns_invoice_mail_pending.11']).ready,false);
  storage.ns_invoice_mail_device=JSON.stringify({url:'https://script.google.com/macros/s/deployment/exec',device:'a'.repeat(64)});
  click('#ns-inv-ok');assert.equal(JSON.parse(storage['ns_invoice_mail_pending.11']).ready,true);
});

test('paid copy checks synced payments and stays independent from the first email',()=>{
  const c=fixture(),q=invoice(123,'2026-12-15'),rows=[{key:'I-123',state:'Sent',summary:'Unpaid'}],docs=[];
  const sheet={getLastRow:()=>rows.length+1,getRange:()=>({getValues:()=>rows.map(x=>[JSON.stringify(x)])})};
  c.invoice_=()=>q;c.ledger_=()=>sheet;c.lock_=fn=>fn();c.signature_=s=>crypto.createHash('sha256').update(s).digest('hex');
  c.Utilities={getUuid:()=>crypto.randomUUID()};c.createJob_=(j,doc)=>{rows.push({...j,state:'Queued'});docs.push(doc)};
  const req={id:123,number:q.quoteNum,email:customer.email,total:10750,action:'paidInfo'};
  assert.throws(()=>c.paidCopy_(req),/zero balance/);
  q.paymentHistory=[{amount:12},{type:'net30',amount:107.5}];
  assert.throws(()=>c.paidCopy_(req),/zero balance/);
  q.paymentHistory.push({amount:95.5});
  assert.throws(()=>c.paidCopy_({...req,email:'wrong@example.test'}),/billing email/);
  const info=c.paidCopy_(req);
  const send={...req,...info,action:'paidCopy'};
  q.customer={...customer,name:'Changed'};assert.throws(()=>c.paidCopy_(send),/changed/);q.customer=customer;
  const first=c.paidCopy_(send);
  assert.match(first.key,/^I-123-paid-/);assert.match(docs[0],/PAID IN FULL/);assert.match(docs[0],/\$0\.00/);assert.doesNotMatch(docs[0],/29\.17|profit/);
  assert.equal(rows[0].summary,'Unpaid');assert.throws(()=>c.paidCopy_(send),/changed/);
  assert.throws(()=>c.paidCopy_({...send,...c.paidCopy_(req)}),/pending/);
  rows[1].sentAt=123;rows[1].state='Sent';
  const again=c.paidCopy_({...send,...c.paidCopy_(req)});assert.notEqual(again.key,first.key);
  c.get_=(_,k)=>rows.find(r=>r.key===k);c.put_=()=>{};
  q.paymentHistory=[];c.dispatchOne_(again.key);assert.equal(rows[2].state,'Cancelled');
  q.amountPaid=107.5;q.removed=true;assert.throws(()=>c.paidCopy_(req),/saved invoice/);
  const post=payload=>JSON.parse(c.doPost({postData:{contents:JSON.stringify(payload)}}));
  c.ContentService={MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>text})};
  assert.equal(post(req).ok,false);assert.equal(post(send).ok,false);
});
test('paid copy frontend handles legacy payments, credits, missing email and partial invoices',()=>{
  const ctx={document:{readyState:'loading',addEventListener(){}},window:{}};
  vm.runInNewContext(src('norwood-invoice-mail.js').replace('  function history() {','  window.request=paidRequest; function history() {'),ctx);
  const q=invoice(123,'2026-12-15',{amountPaid:107.5}),request=ctx.window.request;
  assert.equal(request(q).total,10750);
  assert.throws(()=>request({...q,type:'quote'}));assert.throws(()=>request({...q,customer:{}}));
  q.paymentHistory=[{type:'net30',amount:100},{amount:100}];assert.throws(()=>request(q));
  q.returnsHistory=[{creditAmount:7.5}];assert.equal(request(q).email,customer.email);
});

test('future invoice and paid copies use the branded document with safe customer data',()=>{
  const c=fixture(), q=invoice(999,'2026-12-15',{customer:{...customer,rep:'Lance',addr:'123 Example Rd',notes:'<script>alert(1)</script>'},paymentHistory:[{amount:25,method:'Cash',date:'Dec 15',notes:'private reference'}]});
  const render=()=>c.invoiceDocument_(q,c.snapshot_(q));
  const html=render();
  for(const term of ['NORWOOD SUPPLY','#DCEBF7','#c62828','Order Confirmation','DEPOSIT RECEIVED','BALANCE DUE $82.50','ns-document-seal','Payment History','Customer Signature','Hand: RH','&lt;script&gt;'])assert.ok(html.includes(term),term);
  assert.doesNotMatch(html,/<script>|private reference|29\.17|20\.83|profit|cost/i);
  assert.equal((html.match(/class="inv-banner"/g)||[]).length,1);
  q.lines=Array.from({length:44},(_,i)=>({...q.lines[0],item:'Example '+i,description:'Example '+i}));
  const multi=render();assert.equal((multi.match(/class="inv-page"/g)||[]).length,3);
  assert.equal((multi.match(/INVOICE TOTAL/g)||[]).length,1);
  assert.equal((multi.match(/class="inv-stamp /g)||[]).length,1);
  q.lines[0].doorSpec={hand:'<img onerror=bad>'};assert.doesNotMatch(render(),/<img onerror/);
});
