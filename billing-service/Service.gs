const SOURCE_ = 'https://firestore.googleapis.com/v1/projects/norwood-supply/databases/(default)/documents';
const property_ = () => PropertiesService.getScriptProperties();
const random_ = () => Utilities.getUuid().replace(/-/g,'') + Utilities.getUuid().replace(/-/g,'');
function lock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}
function ledger_() { return SpreadsheetApp.openById(property_().getProperty('ledger')).getSheetByName('Delivery'); }
function row_(sheet,key) {
  if (sheet.getLastRow() < 2) return 0;
  const c = sheet.getRange(2,1,sheet.getLastRow()-1,1).createTextFinder(key).matchEntireCell(true).findNext();
  return c ? c.getRow() : 0;
}
function get_(sheet,key) {
  const n = row_(sheet,key);
  return n ? JSON.parse(sheet.getRange(n,2).getValue()) : null;
}
function put_(sheet,j) {
  const n = row_(sheet,j.key) || sheet.getLastRow()+1;
  sheet.getRange(n,1,1,2).setValues([[j.key,JSON.stringify(j)]]);
}
function installBilling_() {
  const account = Session.getEffectiveUser().getEmail().toLowerCase();
  if (account !== BILLING_FROM && !GmailApp.getAliases().map(norm_).includes(BILLING_FROM)) throw Error('Sign in to the Norwood office mailbox or verify its Gmail send-as alias.');
  const url = ScriptApp.getService().getUrl();
  if (!url || !url.endsWith('/exec')) throw Error('Deploy this project as a web app before installing.');
  // Verify the clock will have access to the same invoice source as the pricing tool.
  sourcePage_(1,'');
  lock_(() => {
    const p = property_();
    if (!p.getProperty('ledger')) {
      const book = SpreadsheetApp.create('Norwood billing delivery history');
      book.getSheets()[0].setName('Delivery').appendRow(['Delivery ID','Private delivery record']);
      book.insertSheet('Setup');
      book.insertSheet('Billing accounts').appendRow(['Invoice record','Authorized customer and email']);
      const folder = DriveApp.createFolder('Norwood sent invoice copies');
      p.setProperties({ledger:book.getId(),folder:folder.getId(),staff:random_(),sign:random_(),nextMonth:day_(Date.now()).slice(0,7)});
    }
    p.setProperty('url',url);
    const setup = SpreadsheetApp.openById(p.getProperty('ledger')).getSheetByName('Setup');
    if (!p.getProperty('baseline')) {
      const accounts=setup.getParent().getSheetByName('Billing accounts');
      let after='',rows=[];
      do {
        const page=sourcePage_(40,after);
        for(const doc of page) {
          const q=fields_(doc.fields), account=account_(q);
          if(!q.removed && account) rows.push([String(q.id),account]);
        }
        after=page.length===40 ? page[page.length-1].name : '';
      } while(after);
      if(rows.length) accounts.getRange(2,1,rows.length,2).setNumberFormat('@').setValues(rows);
      p.setProperty('baseline',String(Date.now()));
    }
    setup.getRange('A1:A4').setValues([['Norwood invoice email'],['Private device connection. Paste into Invoice email on each staff device.'],[url+'|'+p.getProperty('staff')],['Sender: '+BILLING_FROM]]);
    const triggers = ScriptApp.getProjectTriggers().map(t=>t.getHandlerFunction());
    if (!triggers.includes('dispatchBilling_')) ScriptApp.newTrigger('dispatchBilling_').timeBased().everyMinutes(5).create();
    if (!triggers.includes('closeMonth_')) ScriptApp.newTrigger('closeMonth_').timeBased().everyHours(1).create();
  });
}
function unpack_(v) {
  if ('mapValue' in v) return fields_(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(unpack_);
  if ('integerValue' in v) return Number(v.integerValue);
  return Object.values(v)[0];
}
function fields_(fields) { return Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,unpack_(v)])); }
function fetchSource_(url,payload) {
  // Use the same public-client read path as the pricing tool. If restricted, use the office identity.
  const o = {muteHttpExceptions:true};
  if (payload) Object.assign(o,{method:'post',contentType:'application/json',payload:JSON.stringify(payload)});
  let r = UrlFetchApp.fetch(url,o);
  if ([401,403].includes(r.getResponseCode())) {
    o.headers = {Authorization:'Bearer '+ScriptApp.getOAuthToken()};
    r = UrlFetchApp.fetch(url,o);
  }
  if (r.getResponseCode() === 404) return null;
  if (r.getResponseCode() !== 200) throw Error('Invoice source unavailable ('+r.getResponseCode()+').');
  return JSON.parse(r.getContentText());
}
function sourcePage_(limit,after) {
  const q = {from:[{collectionId:'ns_quotes'}],where:{fieldFilter:{field:{fieldPath:'type'},op:'EQUAL',value:{stringValue:'invoice'}}},
    orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit};
  if (after) q.startAt={values:[{referenceValue:after}],before:false};
  return (fetchSource_(SOURCE_+':runQuery',{structuredQuery:q}) || []).filter(r=>r.document).map(r=>r.document);
}
function invoice_(id) {
  if (!/^\d{1,18}$/.test(String(id))) throw Error('Invalid invoice identifier.');
  const doc = fetchSource_(SOURCE_+'/ns_quotes/'+id);
  return doc && fields_(doc.fields);
}
function signature_(key,purpose) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(purpose+'|'+key,property_().getProperty('sign'))).replace(/=+$/,'');
}
function token_(key,purpose) { return key+'.'+signature_(key,purpose); }
function keyFrom_(token,purpose) {
  const m = /^([IS]-[\w-]{1,110})\.([\w-]{43})$/.exec(token || '');
  return m && m[2] === signature_(m[1],purpose) ? m[1] : '';
}
function createJob_(j,html) {
  const sheet = ledger_();
  if (get_(sheet,j.key)) return;
  const file = DriveApp.getFolderById(property_().getProperty('folder')).createFile(j.key+'.html',html,MimeType.HTML);
  put_(sheet,Object.assign(j,{file:file.getId(),state:'Queued',created:Date.now(),views:0,opens:0}));
}
function paidVersion_(s) {
  return signature_(JSON.stringify(s),'paidCopy');
}
function paidCopy_(a) {
  return lock_(() => {
    const q=invoice_(a.id);
    if (!q || q.removed || q.type!=='invoice' || String(q.id)!==String(a.id) || q.quoteNum!==a.number)
      throw Error('Open the saved invoice again after it syncs.');
    const s=snapshot_(q);
    if (s.balance || !(s.total>0 && s.paid>0) || s.total!==a.total)
      throw Error('Check the saved payment and total. A paid copy requires a payment and a zero balance.');
    if (!s.email || s.email!==recipient_(a.email))
      throw Error('Check the billing email, save the invoice and wait for it to sync.');
    const sheet=ledger_(), prefix='I-'+s.id+'-paid-';
    const rows=sheet.getLastRow()-1;
    const copies=rows ? sheet.getRange(2,2,rows,1).getValues().map(r=>JSON.parse(r[0])).filter(j=>j.key.startsWith(prefix)) : [];
    const last=copies[copies.length-1], version=paidVersion_(s);
    const previous=last ? last.key : '';
    if (a.action==='paidInfo') return {ok:true,previous,version,to:s.email,paid:money_(s.paid),last:publicStatus_(last)};
    if (a.previous!==previous || a.version!==version) throw Error('This invoice or its delivery history changed. Reopen Send Paid Copy to check it.');
    if (last && !last.sentAt && last.state!=='Cancelled') throw Error('A paid copy is pending. Check Invoice email history first.');
    const key=prefix+Utilities.getUuid();
    createJob_({key,paidId:s.id,version,to:s.email,account:account_(q),number:s.number,
      subject:'Norwood Supply paid invoice '+s.number,
      summary:'Paid in full · Payments '+money_(s.paid)+' · Balance due $0.00'},
      frame_('Paid invoice '+s.number,invoiceBody_(s)));
    return {key};
  });
}
function queueInvoice_(a) {
  const q = invoice_(a.id);
  if (!q) throw Error('Waiting for this invoice to sync.');
  if (q.removed || q.type !== 'invoice') throw Error('This record is no longer an active invoice.');
  const s = snapshot_(q);
  if (!s.email || s.email !== recipient_(a.email) || s.number !== a.number) throw Error('Check the billing email and saved invoice, then retry.');
  return lock_(() => {
    const key = 'I-'+s.id;
    const accounts=SpreadsheetApp.openById(property_().getProperty('ledger')).getSheetByName('Billing accounts');
    accounts.getRange(row_(accounts,s.id) || accounts.getLastRow()+1,1,1,2).setNumberFormat('@').setValues([[s.id,account_(q)]]);
    createJob_({key,to:s.email,account:account_(q),number:s.number,subject:'Norwood Supply invoice '+s.number,
      summary:'Invoice total '+money_(s.total)+' · Balance due '+money_(s.balance)+' · '+status_(s)},frame_('Invoice '+s.number,invoiceBody_(s)));
    return publicStatus_(get_(ledger_(),key));
  });
}
function closeMonth_() {
  const month = property_().getProperty('nextMonth');
  if (!month || month > previousMonth_(day_(Date.now()))) return;
  const records = []; let after = '';
  do {
    const page = sourcePage_(35,after);
    page.forEach(d=>records.push(fields_(d.fields)));
    after = page.length === 35 ? page[page.length-1].name : '';
  } while (after);
  const accounts=SpreadsheetApp.openById(property_().getProperty('ledger')).getSheetByName('Billing accounts');
  const n=accounts.getLastRow()-1, approved=new Map(n?accounts.getRange(2,1,n,2).getDisplayValues():[]);
  const eligible=[],review=[];
  for(const q of records) {
    if(q.removed)continue;
    if(approved.get(String(q.id))===account_(q) && account_(q)) eligible.push(q);
    else {const s=snapshot_(q,month);if(s.date.slice(0,7)<=month && (s.activity || s.balance))review.push(s.number);}
  }
  const {groups,missing} = statementGroups_(eligible,month);
  for (const [account,items] of groups) {
    const key = 'S-'+month+'-'+signature_(account,'account');
    lock_(()=>createJob_({key,account,to:items[0].email,number:month,subject:'Norwood Supply statement for '+month,
      summary:items.length+' invoice(s) · Month-end balance '+money_(items.reduce((n,s)=>n+s.balance,0))},statementHtml_(month,items)));
  }
  const setup = SpreadsheetApp.openById(property_().getProperty('ledger')).getSheetByName('Setup');
  setup.getRange('A6:A7').setValues([['Last statement month: '+month],['Check customer and billing email for: '+(review.concat(missing).join(', ') || 'None')]]);
  property_().setProperty('nextMonth',nextMonth_(month));
}
function message_(j,preview) {
  const url = property_().getProperty('url'), label = j.key.startsWith('I-') ? 'invoice' : 'statement';
  const intro = 'Your '+label+' from Norwood Supply is ready.';
  return '<p>'+intro+'</p><p>'+esc_(j.summary)+'</p><p>'+(preview?'View '+label:'<a href="'+url+'?v='+token_(j.key,'view')+'">View '+label+'</a>')+'</p><p>Thank you,<br>Norwood Supply<br>(904) 768-6818</p><small>Reference '+esc_(j.key)+'</small>'+(preview?'':'<img width="1" height="1" alt="" src="'+url+'?o='+token_(j.key,'open')+'">');
}
function fileHtml_(j) { return DriveApp.getFileById(j.file).getBlob().getDataAsString(); }
function dispatchOne_(key) {
  lock_(() => {
    const sheet = ledger_(), j=get_(sheet,key);
    if (!j || j.sentAt || j.state==='Cancelled' || j.state==='Needs review') return;
    try {
      if (j.key.startsWith('I-') && (!j.draft || j.paidId)) {
        const q = invoice_(j.paidId || key.slice(2));
        if (j.paidId && (!q || q.removed || q.type!=='invoice' || paidVersion_(snapshot_(q))!==j.version)) {
          j.state=j.draft?'Needs review':'Cancelled'; j.error='Invoice changed. Check payment and delivery before sending.'; put_(sheet,j); return;
        }
        if (!q || q.removed || q.type!=='invoice' || recipient_((q.customer||{}).email)!==j.to) {
          j.state='Cancelled'; j.error='Invoice removed or billing email changed.'; put_(sheet,j); return;
        }
      }
      if (!j.draft) {
        if (MailApp.getRemainingDailyQuota()<1) return;
        const pdf=Utilities.newBlob(fileHtml_(j),'text/html').getAs('application/pdf').setName(j.number+'.pdf');
        const opt={name:'Norwood Supply',htmlBody:message_(j,false),replyTo:BILLING_FROM,attachments:[pdf]};
        j.emailArchive=frame_(j.subject,'<p>To '+esc_(j.to)+'</p>'+message_(j,true));
        if (norm_(Session.getEffectiveUser().getEmail())!==BILLING_FROM) opt.from=BILLING_FROM;
        const plain=j.summary+'\n\n'+property_().getProperty('url')+'?v='+token_(key,'view')+'\n\nNorwood Supply · Reference '+key;
        j.draft=GmailApp.createDraft(j.to,j.subject,plain,opt).getId();
        put_(sheet,j); SpreadsheetApp.flush();
      }
      let draft;
      try { draft=GmailApp.getDraft(j.draft); } catch(e) { draft=null; }
      if (!draft) {
        const threads=GmailApp.search('in:sent to:'+j.to+' "'+key+'"',0,10);
        const hit=threads.flatMap(t=>t.getMessages()).find(m=>m.getSubject()===j.subject && m.getPlainBody().includes('Reference '+key));
        if (!hit) { j.state='Needs review'; j.error='Original Gmail draft is unavailable. Check Sent before taking action.'; }
        else { j.state='Sent'; j.sentAt=+hit.getDate(); j.message=hit.getId(); delete j.error; }
      } else {
        const sent=draft.send();
        j.state='Sent'; j.sentAt=+sent.getDate(); j.message=sent.getId(); delete j.error;
      }
    } catch(e) { j.state='Retry pending'; j.error=String(e.message || e).slice(0,250); }
    put_(sheet,j);
  });
}
function dispatchBilling_() {
  const sheet=ledger_(), last=sheet.getLastRow();
  if(last<2) return;
  const jobs=sheet.getRange(2,2,last-1,1).getValues().map(r=>JSON.parse(r[0])).filter(j=>['Queued','Retry pending'].includes(j.state));
  jobs.sort((a,b)=>(a.attemptAt||0)-(b.attemptAt||0));
  const start=Date.now();
  for (const j of jobs) {
    if (Date.now()-start>220000 || MailApp.getRemainingDailyQuota()<1) break;
    lock_(()=>{const s=ledger_(),v=get_(s,j.key);v.attemptAt=Date.now();put_(s,v);});
    dispatchOne_(j.key);
  }
}
function publicStatus_(j) {
  return j ? {key:j.key,to:j.to,subject:j.subject,state:j.state,error:j.error || '',sentAt:j.sentAt || 0,opens:j.opens,views:j.views,firstView:j.firstView,lastView:j.lastView,lastOpen:j.lastOpen} : null;
}
const json_ = x => ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
function doPost(e) {
  try {
    const a=JSON.parse(e.postData.contents);
    if (a.action==='staffSetupRequest') {
      requestBillingSetupCode_(a.email);
      return json_({ok:true});
    }
    if (a.action==='staffSetupVerify') return json_({ok:true,device:verifyBillingSetupCode_(a.email,a.code)});
    if (!validBillingDevice_(a.device)) throw Error('Connect this staff device first.');
    if (a.action==='ping') return json_({ok:true,sender:BILLING_FROM});
    if (a.action==='paidInfo' || a.action==='paidCopy') {
      const result=paidCopy_(a);
      if (a.action==='paidInfo') return json_(result);
      dispatchOne_(result.key);
      return json_({ok:true,job:publicStatus_(get_(ledger_(),result.key))});
    }
    if (a.action==='queue') {
      const j=queueInvoice_(a);
      if(j.state==='Queued') dispatchOne_(j.key);
      return json_({ok:true,job:publicStatus_(get_(ledger_(),j.key))});
    }
    if (a.action==='list') {
      const s=ledger_(), count=s.getLastRow()-1, query=norm_(a.query);
      const rows=count?s.getRange(2,2,count,1).getValues().map(r=>JSON.parse(r[0])).reverse():[];
      const hits=rows.filter(j=>!query || norm_([j.subject,j.to,j.account,j.state].join(' ')).includes(query));
      const offset=Math.max(0,Math.floor(Number(a.offset)||0));
      const setup=s.getParent().getSheetByName('Setup');
      return json_({ok:true,jobs:hits.slice(offset,offset+25).map(publicStatus_),total:hits.length,review:setup.getRange('A7').getDisplayValue()});
    }
    if (a.action==='status') {
      const s=ledger_(),j=get_(s,'I-'+String(a.id)), account=j && j.account || (a.account || '');
      const statements = account && s.getLastRow()>1 ? s.getRange(2,2,s.getLastRow()-1,1).getValues().map(r=>JSON.parse(r[0])).filter(v=>v.key.startsWith('S-') && v.account===account).reverse().map(publicStatus_) : [];
      return json_({ok:true,job:publicStatus_(j),statements});
    }
    if (a.action==='preview') {
      const j=get_(ledger_(),String(a.key));
      if (!j) throw Error('No archived copy found.');
      return json_({ok:true,html:a.part==='email'?j.emailArchive:fileHtml_(j)});
    }
    throw Error('Unknown action.');
  } catch(err) { return json_({ok:false,error:String(err.message || err)}); }
}
function recordView(token,nonce) {
  const key=keyFrom_(token,'view');
  if (!key || !/^[\da-f-]{36}$/.test(nonce || '')) throw Error('This link is unavailable.');
  return lock_(()=>{
    const s=ledger_(),j=get_(s,key);
    if (!j || !j.sentAt) throw Error('This link is unavailable.');
    const html=fileHtml_(j), recent=j.recentViews || [];
    if (!recent.includes(nonce)) {
      j.views++; j.lastView=Date.now(); j.firstView=j.firstView || j.lastView;
      j.recentViews=recent.concat(nonce).slice(-32);put_(s,j);
    }
    return html;
  });
}
function doGet(e) {
  const o=e.parameter.o, v=e.parameter.v;
  if (o) {
    const key=keyFrom_(o,'open');
    if (key) lock_(()=>{const s=ledger_(),j=get_(s,key);if(j){j.opens++;j.lastOpen=Date.now();put_(s,j);}});
    return ContentService.createTextOutput('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>').setMimeType(ContentService.MimeType.XML);
  }
  if (!keyFrom_(v,'view')) return HtmlService.createHtmlOutput('This link is unavailable.');
  const label=v.startsWith('S-')?'statement':'invoice';
  const page=frame_('Your Norwood Supply '+label,'<button id="open">Open '+label+'</button><p id="msg"></p><script>document.getElementById("open").onclick=function(){this.disabled=true;document.getElementById("msg").textContent="Opening…";google.script.run.withSuccessHandler(function(html){document.open();document.write(html);document.close()}).withFailureHandler(function(){document.getElementById("msg").textContent="Could not open this document. Try again.";document.getElementById("open").disabled=false}).recordView('+JSON.stringify(v)+','+JSON.stringify(Utilities.getUuid())+')}</script>');
  return HtmlService.createHtmlOutput(page).setTitle('Norwood Supply '+label).addMetaTag('viewport','width=device-width, initial-scale=1');
}

function installNorwoodBilling() {
  const user = norm_(Session.getActiveUser().getEmail());
  if (!user || user !== norm_(Session.getEffectiveUser().getEmail()) || user !== BILLING_FROM) throw Error('Run setup as the office mailbox owner.');
  installBilling_();
}

function staffAllowed_(email) {
  const entries = (property_().getProperty('billingSetupRecipients') || '').split(',');
  return Boolean(email) && entries.some(item => item.trim().toLowerCase() === email);
}

function validBillingDevice_(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) return false;
  const properties = property_();
  if (value === properties.getProperty('staff')) return true;
  const email = properties.getProperty('billingDevice.' + signature_(value,'staffDevice'));
  return Boolean(email) && staffAllowed_(email);
}

function requestBillingSetupCode_(address) {
  const email = recipient_(address);
  if (!staffAllowed_(email)) return;
  lock_(() => {
    const properties = property_();
    const key = 'billingCode.' + email;
    const previous = JSON.parse(properties.getProperty(key) || '{}');
    const now = Date.now();
    const date = day_(now);
    const count = previous.date === date ? previous.count : 0;
    if (now - (previous.sent || 0) < 60000 || count >= 12) return;
    const code = random_().slice(0,10).toUpperCase();
    const challenge = {date, count:count+1, sent:now, attempts:0, hash:signature_(email+'|'+code,'staffCode')};
    properties.setProperty(key, JSON.stringify(challenge));
    const body = 'Your Norwood invoice email setup code is '+code+'. It expires in 10 minutes. Enter it on the Norwood setup page in your work browser. If you did not request it, you can ignore this email.';
    GmailApp.sendEmail(email, 'Your Norwood browser setup code', body, {name:'Norwood Supply', replyTo:BILLING_FROM});
  });
}

function verifyBillingSetupCode_(address, input) {
  const email = recipient_(address);
  const code = String(input || '').trim().toUpperCase();
  const invalid = 'The code is invalid or expired. Check the latest email or request a new code.';
  if (!staffAllowed_(email) || !/^[A-F0-9]{10}$/.test(code)) throw Error(invalid);
  return lock_(() => {
    const properties = property_();
    const key = 'billingCode.' + email;
    const challenge = JSON.parse(properties.getProperty(key) || '{}');
    if (!challenge.hash || challenge.attempts >= 5 || Date.now() - challenge.sent >= 600000) throw Error(invalid);
    if (challenge.hash !== signature_(email+'|'+code,'staffCode')) {
      challenge.attempts++;
      properties.setProperty(key, JSON.stringify(challenge));
      throw Error(invalid);
    }
    const url = properties.getProperty('url');
    if (!url || !url.endsWith('/exec')) throw Error('The office connection is unavailable.');
    const device = random_();
    delete challenge.hash;
    const changes = {};
    changes[key] = JSON.stringify(challenge);
    changes['billingDevice.' + signature_(device,'staffDevice')] = email;
    properties.setProperties(changes);
    return device;
  });
}

