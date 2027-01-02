/* Keep Inventory inside the pricing tool; load it only when selected. */
(function(root){
'use strict';
var D=root.document;
function openInventory(){root.showPage('inventory',D.getElementById('tab-inventory'));}
function mount(){
  var first=D.querySelector('.page');if(!first||D.getElementById('page-inventory'))return;
  var page=D.createElement('div');page.id='page-inventory';page.className='page';
  page.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px"><strong>Inventory Manager</strong><a href="inventory.html?v=20261002-inv-fallback" target="_blank" rel="noopener" style="font-size:12px;color:#195e94">Open separately</a></div><iframe id="norwood-inventory-frame" title="Norwood Inventory Manager" allow="camera" style="display:block;width:100%;height:calc(100vh - 190px);min-height:580px;border:1px solid #d7dedf;border-radius:9px;background:#f5f7fa"></iframe>';
  first.parentNode.insertBefore(page,first);
  var pictures=D.createElement('div');pictures.id='page-door-pictures';pictures.className='page';
  pictures.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px"><button class="btn btn-g" id="pictures-back-to-quote">Back to quote</button><a href="door-pictures.html" target="_blank" rel="noopener" style="font-size:14px;color:#195e94">Open pictures separately</a></div><iframe id="norwood-door-pictures-frame" title="Norwood Door Picture Library" allow="clipboard-write" style="display:block;width:100%;height:calc(100vh - 190px);min-height:580px;border:1px solid #d7dedf;border-radius:9px;background:#f4f3ef"></iframe>';
  first.parentNode.insertBefore(pictures,first);
  D.getElementById('pictures-back-to-quote').onclick=function(){root.showPage('quote',D.getElementById('tab-quote'));};
  var show=root.showPage;
  root.showPage=function(name,button){show(name,button);if(name==='door-pictures'){var picturesFrame=D.getElementById('norwood-door-pictures-frame');if(!picturesFrame.getAttribute('src'))picturesFrame.src='door-pictures.html?embedded=1&v=20261003-transparent-glass';}if(name==='inventory'){var frame=D.getElementById('norwood-inventory-frame');if(!frame.getAttribute('src'))frame.src='inventory.html?embedded=1&v=20261002-inv-fallback';}};
  root.NWNavigation={openInventory:openInventory};
}
if(D.readyState==='loading')D.addEventListener('DOMContentLoaded',mount);else mount();
})(window);

/* Load the engineered-wood category on every existing pricing-tool entry point. */
(function(){var s=document.createElement('script');s.src='norwood-beams.js?v=20261008-bluelinx';document.head.appendChild(s);})();

/* Quick, read-only lookup based on the current in-app product catalog. */
(function(root){
'use strict';
var D=root.document;
function esc(v){return String(v == null ? '' : v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function catalog(){
 var list=[];try{if(Array.isArray(products))list=products.slice();}catch(e){}
 var ids=new Set(list.map(function(p){return String(p.id);}));
 try{var edits=JSON.parse(localStorage.getItem('ns_edits')||'{}');Object.keys(edits).forEach(function(id){var p=edits[id];if(p && /^SO-/.test(String(p.sku||''))&&!ids.has(String(p.id))){list.push(Object.assign({},p,{lookupSource:'Saved custom item'}));ids.add(String(p.id));}});}catch(e){}
 try{var quotes=JSON.parse(localStorage.getItem('ns_quotes')||'[]');if(Array.isArray(quotes))quotes.forEach(function(q){if(!q||!Array.isArray(q.lines))return;q.lines.forEach(function(p){if(!p||!(p.isCustom||p.sku==='CUSTOM'||p.sku==='SO-DOOR'))return;list.push(Object.assign({},p,{lookupSource:'Previous quote '+(q.quoteNum||'')+' · '+(q.date||'date unavailable')+' — verify cost'}));});});}catch(e){}
 return list;
}
function lookupPrice(p){
 var cost=Number(p.cost);
 if(isLumberPricedProduct(p)){
  if(cost>0)return '$'+calcRetail(cost,getCategoryGM(p),p.fixedRetail,p).toFixed(2);
 }else if(Number.isFinite(cost)&&cost>0){
  return '$'+(Math.round((cost*1.3+Number.EPSILON)*100)/100).toFixed(2);
 }
 return 'Cost unavailable — verify price';
}
function options(el, values, first){var old=el.value;el.innerHTML='<option value="">'+first+'</option>'+values.map(function(v){return '<option value="'+esc(v)+'">'+esc(v)+'</option>';}).join('');if(values.indexOf(old)!==-1)el.value=old;}
function sorted(values){return Array.from(new Set(values.filter(Boolean))).sort(function(a,b){return a.localeCompare(b,undefined,{numeric:true});});}
function mount(){
 var nav=D.querySelector('.nav'), first=D.querySelector('.page');if(!nav||!first||D.getElementById('page-price-list'))return;
 var tab=D.createElement('button');tab.className='tab';tab.id='tab-price-list';tab.textContent='💲 Price List';tab.title='Look up catalog prices';tab.onclick=function(){root.showPage('price-list',tab);refresh();};
 var anchor=D.getElementById('tab-quote');nav.insertBefore(tab,anchor ? anchor.nextSibling : null);
 var page=D.createElement('div');page.id='page-price-list';page.className='page';page.innerHTML='<section style="background:white;padding:20px;border-radius:10px"><h2 style="margin:0 0 6px">Price List</h2><p style="margin:0 0 16px;color:#526173">Lumber and plywood use their catalog selling prices. Other prices are cost plus 30%. Sales tax extra. Door options and custom configurations require a quote. <a href="lumber-counter-prices.pdf?v=20261130" target="_blank" rel="noopener">Open lumber counter sheet (PDF)</a></p><div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:14px"><label>Category<br><select id="pl-category" style="min-width:190px;padding:9px"><option value="">All categories</option></select></label><label>Type<br><select id="pl-group" style="min-width:190px;padding:9px"><option value="">All types</option></select></label><label>Search<br><input id="pl-search" type="search" placeholder="Item, size or SKU" style="min-width:220px;padding:9px"></label></div><div id="pl-count" aria-live="polite" style="margin-bottom:10px;color:#526173"></div><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;text-align:left"><thead><tr><th style="padding:9px;border-bottom:2px solid #ddd">Item / size</th><th style="padding:9px;border-bottom:2px solid #ddd">Category / type</th><th style="padding:9px;border-bottom:2px solid #ddd">Unit</th><th style="padding:9px;border-bottom:2px solid #ddd">Price</th></tr></thead><tbody id="pl-results"></tbody></table></div></section>';
 first.parentNode.insertBefore(page,first);
 var cat=D.getElementById('pl-category'),group=D.getElementById('pl-group'),search=D.getElementById('pl-search');
 function refresh(){var list=catalog();options(cat,sorted(list.map(function(p){return String(p.category||'Other');})),'All categories');var filtered=list.filter(function(p){return !cat.value||String(p.category||'Other')===cat.value;});options(group,sorted(filtered.map(function(p){return String(p.group||'');})),'All types');var q=search.value.trim().toLowerCase();filtered=filtered.filter(function(p){return (!group.value||p.group===group.value)&&(!q||[p.item,p.name,p.description,p.size,p.sku,p.category,p.group].join(' ').toLowerCase().indexOf(q)!==-1);});D.getElementById('pl-count').textContent=filtered.length+' item'+(filtered.length===1?'':'s')+' found';D.getElementById('pl-results').innerHTML=filtered.map(function(p){var price=lookupPrice(p);return '<tr><td style="padding:9px;border-bottom:1px solid #eee"><strong>'+esc(p.item||p.name||'Unnamed item')+'</strong>'+(p.size?' · '+esc(p.size):'')+(p.sku?'<br><small>SKU '+esc(p.sku)+'</small>':'')+(p.lookupSource?'<br><small>'+esc(p.lookupSource)+'</small>':'')+'</td><td style="padding:9px;border-bottom:1px solid #eee">'+esc(p.category||'Other')+(p.group?'<br><small>'+esc(p.group)+'</small>':'')+'</td><td style="padding:9px;border-bottom:1px solid #eee">'+esc(p.uom||'each')+'</td><td style="padding:9px;border-bottom:1px solid #eee;white-space:nowrap">'+esc(price)+'</td></tr>';}).join('')||'<tr><td colspan="4" style="padding:16px">No matching items found.</td></tr>';}
 cat.onchange=function(){group.value='';refresh();};group.onchange=refresh;search.oninput=refresh;
}
if(D.readyState==='loading')D.addEventListener('DOMContentLoaded',mount);else mount();
})(window);

/* Invoice aging is isolated from the pricing and payment write paths. */
(function(){
 var css=document.createElement('link');css.rel='stylesheet';css.href='norwood-invoice-aging.css?v=20261112-over45';document.head.appendChild(css);
 var script=document.createElement('script');script.src='norwood-invoice-aging.js?v=20261112-over45-2';document.head.appendChild(script);
})();


/* Office yard count viewer. Only attach the encrypted log while visible. */
(function(root){
 'use strict';
 const D=root.document;
 function mount(){
  const nav=D.querySelector('.nav'),first=D.querySelector('.page');
  if(!nav||!first||D.getElementById('tab-yard'))return;
  const tab=D.createElement('button');
  tab.id='tab-yard';tab.className='tab';tab.textContent='🪵 Yard Counts';
  tab.onclick=()=>root.showPage('yard',tab);
  nav.append(tab);
  const page=D.createElement('div');page.id='page-yard';page.className='page';
  first.before(page);
  page.innerHTML=`<section style="max-width:1160px;margin:auto;color:#172d42">
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
      <h2 style="flex:auto">Yard Counts</h2>
      <a href="inventory.html?v=yard" target="_blank" rel="noopener" style="color:#145a8c">Inventory Manager</a>
      <button class="btn btn-g" data-refresh>Refresh</button>
    </div>
    <p style="margin:10px 0">Last physical count for each product and location. Sales and deliveries may have changed stock.</p>
    <form hidden style="padding:14px;background:white;border-radius:10px">
      <label>Connect this browser to the existing sheet<br>
      <input type="password" autocomplete="off" required placeholder="Paste the full crew link" style="padding:12px;width:min(100%,460px);font-size:16px"></label>
      <button class="btn btn-g">Connect</button>
    </form>
    <div data-tools hidden>
      <input type="search" aria-label="Search yard counts" placeholder="Search product, SKU or rack" style="width:min(100%,430px);font-size:16px;padding:11px;margin:6px 12px 6px 0;border-radius:8px;border:1px solid #94a3b8">
      <label><input type="checkbox"> Include earlier counts</label>
    </div>
    <p role="status" style="font-weight:bold;margin:10px 0"></p>
    <div data-list style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px;align-items:start"></div>
  </section>`;
  const get=s=>page.querySelector(s),list=get('[data-list]'),form=get('form'),tools=get('[data-tools]'),search=get('[type=search]'),history=get('[type=checkbox]'),status=get('[role=status]');
  let generation=0,stop,ready;
  function close(){generation++;if(stop)stop();stop=null}
  function load(){
    if(root.yardStore)return Promise.resolve();
    if(!ready)ready=new Promise((resolve,reject)=>{
      const s=D.createElement('script');s.src='yard-store.js?v=20270102';
      s.onload=resolve;s.onerror=()=>{ready=null;reject(Error('Could not load viewer.'))};D.head.append(s);
    });
    return ready;
  }
  async function open(token){
    close();
    const current=generation;
    list.replaceChildren();tools.hidden=true;form.hidden=true;
    status.textContent='Loading yard counts…';
    function fail(e){
      if(current!==generation)return;
      form.hidden=false;status.textContent='Unable to refresh. '+e.message;
    }
    try{
      const key=token||localStorage.getItem('nsYardSheet');
      if(!key){form.hidden=false;status.textContent='Use the same link the crew uses.';return}
      await load();
      const api=await root.yardStore(root.firebase.firestore(),key);
      if(token&&!await api.catalog())throw Error('Sheet not found. Check the link.');
      if(current!==generation)return;
      if(token)localStorage.setItem('nsYardSheet',key);
      stop=api.watch((rows,cached)=>{
        if(current!==generation)return;
        tools.hidden=false;
        function draw(){
          const seen=new Set(),cards=[],query=search.value.trim().toLowerCase();
          for(const row of rows){
            const id=JSON.stringify([row.name,row.place]).toLowerCase();
            if(!history.checked&&seen.has(id))continue;
            seen.add(id);
            if(!id.includes(query))continue;
            const card=root.yardCard(row,api);
            const tag=D.createElement('small');tag.style.display='block';tag.style.marginTop='8px';
            tag.textContent=row.posted?'Applied to inventory':'Physical count only';
            card.append(tag);cards.push(card);
          }
          list.replaceChildren(...cards);
          status.textContent=cached?'Waiting for current counts…':!rows.length?'No yard counts yet. Saved counts will appear here.':!cards.length?'No matching counts.':cards.length+' displayed · Jacksonville time';
        }
        search.oninput=history.onchange=draw;draw();
      },fail);
    }catch(e){fail(e)}
  }
  form.onsubmit=e=>{e.preventDefault();const field=get('[type=password]'),key=field.value.trim().split('#').pop();field.value='';open(key)};
  get('[data-refresh]').onclick=()=>open();
  new MutationObserver(()=>{if(page.classList.contains('active'))open();else close()}).observe(page,{attributes:true,attributeFilter:['class']});
 }
 if(D.readyState==='loading')D.addEventListener('DOMContentLoaded',mount);else mount();
})(window);

/* Keep the main navigation in Lance's requested order. */
(function(root){
 'use strict';
 var D=root.document;
 var order=[
  'tab-quote','tab-deliveries','tab-receiving','New Quote','df-tab-btn',
  'tab-invoices','tab-credits','tab-door-pictures','Activity','tab-operations','tab-yard',
  'tab-history','tab-orders','tab-pickup','tab-price-list','tab-polog',
  'tab-inquiries','tab-beams','tab-lumber','tab-admin','tab-catalog',
  'tab-inventory','tab-stocklist','tab-reports'
 ];
 function arrange(){
  var nav=D.querySelector('.nav');
  if(!nav)return;
  var tabs=Array.prototype.slice.call(nav.querySelectorAll(':scope > .tab'));
  function byText(label){
   return tabs.find(function(b){
    return b.textContent.trim().toLowerCase().endsWith(label.toLowerCase());
   })||null;
  }
  var resolved=order.map(function(key){
   return key==='New Quote'||key==='Activity' ? byText(key) : D.getElementById(key);
  }).filter(Boolean);
  var finalOrder=resolved.concat(tabs.filter(function(tab){return resolved.indexOf(tab)===-1;}));
  for(var i=0;i<finalOrder.length;i++){
   var current=nav.querySelectorAll(':scope > .tab');
   if(current[i]!==finalOrder[i])nav.insertBefore(finalOrder[i],current[i]||null);
  }
 }
 function mount(){
  var nav=D.querySelector('.nav');
  if(!nav)return;
  arrange();
  new MutationObserver(arrange).observe(nav,{childList:true});
 }
 if(D.readyState==='loading')D.addEventListener('DOMContentLoaded',mount);else mount();
})(window);

/* Invoice and statement delivery history for the counter. */
(function () {
  var script = document.createElement('script');
  script.src = 'norwood-invoice-mail.js?v=20261215-paid-copy';
  document.head.appendChild(script);
})();

/* Retail reference and report-only special order detail. */
(function(){
  var script = document.createElement('script');
  script.src = 'norwood-special-order-report.js?v=20261213a';
  document.head.appendChild(script);
})();

/* Quote Builder delivery pricing. */
(function(){
  var script = document.createElement('script');
  script.src = 'norwood-delivery-rates.js?v=20270101';
  document.head.appendChild(script);
})();
