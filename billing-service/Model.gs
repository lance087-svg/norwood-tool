// Customer-facing fields are enumerated here. Source records also contain vendor costs.
const BILLING_ZONE = 'America/New_York';
const BILLING_FROM = 'office@norwoodsupply.com';
const money_ = c => '$' + (c / 100).toFixed(2);
const cents_ = n => Math.round((Number(n) || 0) * 100);
const esc_ = v => String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const norm_ = v => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
function recipient_(v) {
  const value = norm_(v);
  return /^[^\s@<>,;:]+@[^\s@<>,;:]+\.[^\s@<>,;:]+$/.test(value) ? value : '';
}
function day_(value) {
  if (!value) return '';
  if (/^\d{4}-\d\d-\d\d$/.test(String(value))) return String(value);
  const d = new Date(value);
  if (!Number.isFinite(+d)) return '';
  if (typeof value === 'string' && !/\d:\d/.test(value)) return d.toISOString().slice(0,10);
  return new Intl.DateTimeFormat('sv-SE',{timeZone:BILLING_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
}
function previousMonth_(day) {
  const [y,m] = day.slice(0,7).split('-').map(Number);
  return new Date(Date.UTC(y,m-2,15)).toISOString().slice(0,7);
}
function nextMonth_(month) {
  const [y,m] = month.split('-').map(Number);
  return new Date(Date.UTC(y,m,15)).toISOString().slice(0,7);
}
function account_(q) {
  const c = q.customer || {}, email = recipient_(c.email), name = norm_(c.co || c.name);
  return email && name && name !== '—' ? JSON.stringify([name,email]) : '';
}
function snapshot_(q, month) {
  const c = q.customer || {}, history = q.paymentHistory || [], returns = q.returnsHistory || [];
  const date = day_(q.createdAt || q.date || Number(q.id));
  const dateOf = p => day_(p.date || p.timestamp) || date;
  const within = p => !month || dateOf(p).slice(0,7) <= month;
  const payments = history.filter(p => p.type !== 'net30' && within(p));
  const legacyDate = day_(q.paidDate || q.paymentDate) || date;
  const paid = history.length ? cents_(payments.reduce((n,p) => n + Number(p.amount || 0), 0)) :
    (!month || legacyDate.slice(0,7) <= month ? cents_(q.amountPaid) : 0);
  const credits = cents_(returns.filter(within).reduce((n,p) => n + Number(p.creditAmount || 0), 0));
  const total = cents_(q.grand), balance = Math.max(0,total-paid-credits);
  return {id:String(q.id),number:q.quoteNum,date, name:String(c.name || ''),company:String(c.co || ''),email:recipient_(c.email),
    billTo:c.addr || '',shipTo:c.shipto || '',due:day_(q.dueDate || (q.ops || {}).dueDate),
    notes:c.notes || '',terms:c.payment || q.payment || '', subtotal:cents_(q.sub),tax:cents_(q.tax),delivery:cents_(q.delivery),discount:cents_(q.discount),
    total,paid,credits,balance,activity:date.slice(0,7) === month ||
      payments.some(p => dateOf(p).slice(0,7) === month) || returns.some(p => dateOf(p).slice(0,7) === month) ||
      (!history.length && paid > 0 && legacyDate.slice(0,7) === month),
    lines:(q.lines || []).map(l => {
      const spec = l.doorSpec || {}, fields = {nominalSize:'Door size',hand:'Hand',swing:'Swing',roughOpening:'Rough opening',netSize:'Net unit size',jambWidth:'Jamb width',jambMaterial:'Jamb material',texture:'Texture',thresholdFinish:'Threshold',hingeFinish:'Hinges',additionalDetails:'Details'};
      return {item:l.item || '',detail:[l.size,l.description,l.sku,...Object.keys(fields).filter(k => spec[k]).map(k => fields[k]+' '+spec[k])].filter(Boolean).join(' · '),
        qty:Number(l.qty || 0),unit:cents_(l.retail),amount:cents_(Number(l.qty)*Number(l.retail)),pending:!!l.pricePending};
    })};
}
function statementGroups_(records,month) {
  const groups = new Map(), missing = [];
  for (const q of records) {
    if (q.type !== 'invoice' || q.removed) continue;
    const s = snapshot_(q,month);
    if (!s.date || s.date.slice(0,7) > month || (!s.activity && !s.balance)) continue;
    const k = account_(q);
    if (!k) { missing.push(s.number); continue; }
    if (!groups.has(k)) groups.set(k,[]);
    groups.get(k).push(s);
  }
  for (const list of groups.values()) list.sort((a,b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  return {groups,missing};
}
function status_(s) { return !s.balance ? 'Paid in full' : s.paid || s.credits ? 'Partial balance' : 'Unpaid'; }
function frame_(title,body) {
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+esc_(title)+'</title><style>body{max-width:780px;margin:24px auto;padding:16px;font:15px/1.5 Arial,sans-serif;color:#192a3b}h1{font-size:25px}h2{font-size:19px}table{border-collapse:collapse;width:100%;margin:16px 0}th,td{text-align:left;padding:8px 4px;border-bottom:1px solid #ccd3d8}td.num,th.num{text-align:right}small{display:block;color:#49545e}.total{font-weight:bold}section{break-inside:avoid}button{font:inherit;padding:8px 14px} @media print{button{display:none}body{margin:0}}</style></head><body><strong>NORWOOD SUPPLY</strong><small>6200 Norwood Ave, Jacksonville, FL 32208 · (904) 768-6818</small><h1>'+esc_(title)+'</h1>'+body+'</body></html>';
}
function invoiceBody_(s) {
  const rows = s.lines.map(l => '<tr><td>'+esc_(l.item)+'<small>'+esc_(l.detail)+'</small></td><td>'+l.qty+'</td><td class="num">'+(l.pending?'Pending':money_(l.unit))+'</td><td class="num">'+(l.pending?'Pending':money_(l.amount))+'</td></tr>').join('');
  const totals = [['Subtotal',s.subtotal],['Sales tax',s.tax],['Delivery',s.delivery],['Discount',-s.discount],['Invoice total',s.total],['Payments',-s.paid],['Credits',-s.credits],['Balance due',s.balance]];
  return '<p>'+[s.company,s.name,s.billTo].filter(Boolean).map(esc_).join('<br>')+'</p><p>Invoice date '+esc_(s.date)+(s.due?' · Due '+esc_(s.due):'')+' · '+status_(s)+'</p>'+(s.shipTo?'<p>Ship to '+esc_(s.shipTo)+'</p>':'')+'<table><thead><tr><th>Item</th><th>Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead><tbody>'+rows+'</tbody></table><table>'+totals.filter(r=>r[1] || ['Subtotal','Sales tax','Invoice total','Balance due'].includes(r[0])).map(r=>'<tr><td>'+r[0]+'</td><td class="num">'+money_(r[1])+'</td></tr>').join('')+'</table>'+(s.balance && s.terms && s.terms !== 'PAID IN FULL'?'<p>Payment terms · '+esc_(s.terms)+'</p>':'')+(s.notes?'<p>'+esc_(s.notes)+'</p>':'');
}
function statementHtml_(month,items) {
  const rows = items.map(s => '<tr><td>'+esc_(s.number)+'<small>'+s.date+'</small></td><td>'+status_(s)+'</td>'+[s.total,s.paid,s.credits,s.balance].map(v=>'<td class="num">'+money_(v)+'</td>').join('')+'</tr>').join('');
  return frame_('Statement · '+month,'<p>'+esc_(items[0].company || items[0].name)+'</p><table><tr><th>Invoice</th><th>Status</th><th>Total</th><th>Payments</th><th>Credits</th><th>Balance</th></tr>'+rows+'</table><p class="total">Month-end balance '+money_(items.reduce((n,s)=>n+s.balance,0))+'</p><h2>Invoice copies</h2>'+items.map(s=>'<section><h2>'+esc_(s.number)+'</h2>'+invoiceBody_(s)+'</section>').join(''));
}
