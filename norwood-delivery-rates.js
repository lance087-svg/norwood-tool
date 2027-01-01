
// Norwood standard delivery rates, 2027
(function(){
  'use strict';
  const limits=[15,25,35,50,60,75];
  const prices=[[50,50,25,0,0],[65,50,35,0,0],[75,65,50,0,0],
    [100,85,65,35,0],[125,100,85,50,0],[150,125,100,75,0]];
  function rate(mi,net){
    if(!Number.isFinite(mi)||mi<0||mi>75||!Number.isFinite(net))return null;
    const row=limits.findIndex(bound=>mi<=bound);
    const cents=Math.round(net*100);
    return prices[row][[50000,100000,200000,400000,Infinity].findIndex(bound=>cents<bound)];
  }
  // Rough service bands only. Never approve a quote from a ZIP estimate.
  const areas=[
    '32202 32204 32205 32206 32207 32208 32209 32210 32211 32216 32218 32219 32220 32225 32254 32277',
    '32003 32073 32097 32212 32217 32221 32222 32223 32224 32226 32233 32244 32246 32250 32256 32257 32258 32259 32266',
    '32009 32011 32034 32065 32068 32081 32082 32095',
    '32040 32043 32046 32063 32080 32084 32086 32092 32033',
    '32087 32091 32656 32058 32083','32055 32025 32177 32131 32145 32137'
  ].map(s=>s.split(' '));
  function init(){
    const el=id=>document.getElementById(id);
    const ship=el('c-shipto'),fee=el('delivery-charge'),bill=el('c-addr');
    if(!ship||!fee||el('nw-rate'))return;
    ship.placeholder='Street, city, FL and ZIP for delivery';
    const panel=document.createElement('div');
    panel.id='nw-rate';
    panel.style.cssText='background:#f4f8f6;padding:10px 15px;color:#164839;font:13px/1.45 system-ui';
    panel.innerHTML='<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><select aria-label="Delivery pricing" id="nw-mode" style="padding:5px"><option value="auto">Standard delivery</option><option value="pickup">Pickup</option><option value="manual">Manual charge</option><option value="saved" disabled>Saved charge</option></select><label>Road miles <input id="nw-mi" type="number" min="0" step="any" placeholder="mi" style="width:68px;padding:5px"></label></div><div id="nw-status" role="status" style="font-weight:600;margin:5px 0"></div><a id="nw-check" target="_blank" rel="noopener noreferrer" style="color:#125882">Check route in Google Maps ↗</a> <label id="nw-rush-label"><input type="checkbox" id="nw-rush"> Rush +$50</label><input id="nw-why" aria-label="Override reason" placeholder="Approval / reason" style="width:100%;padding:5px;box-sizing:border-box">';
    fee.parentElement.after(panel);
    const mode=el('nw-mode'),mi=el('nw-mi'),status=el('nw-status'),map=el('nw-check'),rush=el('nw-rush'),why=el('nw-why');
    const norm=s=>String(s||'').toLowerCase().replace(/[.,\s]+/g,' ').trim();
    const address=()=>ship.value.trim()||bill.value.trim();
    let blocked='',saved=null,seq=0,timer,route='',pending=false;
    function cancel(){seq++;clearTimeout(timer);route='';pending=false}
    const dollars=v=>v.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:2});
    function update(){
      const auto=mode.value==='auto',manual=mode.value==='manual';
      mi.parentElement.hidden=!auto;
      why.hidden=!manual;
      el('nw-rush-label').hidden=!auto;
      map.hidden=!address()||mode.value==='pickup';
      map.href='https://www.google.com/maps/dir/?api=1&origin=6200+Norwood+Ave+Jacksonville+FL+32208&travelmode=driving&destination='+encodeURIComponent(address());
      blocked='';
      function note(s,error=''){
        status.textContent=s; blocked=error;
        status.style.color=error?'#913c0a':'#164839';
      }
      if(mode.value==='saved')return note('Saved price retained. Select Standard to recalculate.');
      if(manual){
        const error=fee.value===''||Number(fee.value)<0?'Enter a delivery amount.':!why.value.trim()?'Enter approval or a reason for the manual price.':'';
        return note(error||'Manual charge locked.',error);
      }
      fee.value='';
      if(!auto)return note('Pickup • no delivery charge');
      if(lines.some(l=>l.quoteOption||l.pricePending))return note('Review delivery separately for options or pending prices.','Choose manual pricing or pickup for options or pending prices.');
      const sub=lines.reduce((s,l)=>s+l.qty*l.retail,0);
      const net=Math.round((sub-Math.round(Number(el('discount-amount').value)||0))*100)/100;
      if(!mi.value){
        const zip=(address().match(/\b\d{5}(?:-\d{4})?\s*(?:USA)?$/i)||[''])[0].slice(0,5);
        const row=areas.findIndex(list=>list.includes(zip));
        const est=row<0||!lines.length?null:rate(limits[row],net)+(rush.checked?50:0);
        const error=pending?'Checking road miles with Google Maps…':'Enter street, city, FL and ZIP or confirm road miles manually.';
        return note(route+(est===null?'':'ZIP estimate '+dollars(est)+' • ')+error,error);
      }
      const miles=Number(mi.value),price=rate(miles,net);
      if(price===null){
        const error=route+'Outside the 75-mile schedule. Review delivery or choose Pickup.';
        return note(error,error);
      }
      if(!lines.length)return note('Add items to calculate delivery.');
      fee.value=String(price+(rush.checked?50:0));
      note(route+(price?dollars(price)+' standard • '+dollars((miles<=35?2000:4000)-net)+' more for free delivery':'Free standard delivery')+(rush.checked?' • Rush +$50':''));
    }
    const render=window.renderSummary;
    window.renderSummary=function(){update();return render.apply(this,arguments)};
    function reset(type){
      cancel();
      mode.value=type;mi.value='';rush.checked=false;why.value='';saved=null;
    }
    function lookup(){
      cancel();
      const key=norm(address());
      mi.value='';
      if(mode.value!=='auto'){renderSummary();return}
      if(key.length>=12&&/^\d+\s/.test(key)&&/\b\d{5}\b/.test(key)&&/[a-z]/.test(key)){
        const match=getSavedQuotes().find(q=>{
          const c=q.customer||{},d=c.deliveryTerms;
          return d&&d.mode==='auto'&&norm(c.shipto||c.addr)===key&&Number.isFinite(d.miles)&&d.miles>0&&d.miles<=75;
        });
        if(match){mi.value=String(match.customer.deliveryTerms.miles);route='Saved mileage • '}
        else {
          const dest=address().replace(/,?\s+USA$/i,'').trim();
          if(/^\d+\s+.+\b32\d{3}(?:-\d{4})?$/.test(dest)&&dest.length<=155){
            pending=true;
            const id=seq;
            timer=setTimeout(async()=>{
              try{
                const r=await fetch('https://script.google.com/macros/s/AKfycbylNxGgiiMbG2jd-i8ezqY7GEpwhI4iYQA2HEFpUdIcVDMgo8F48DAvYR33EGO5t0r-UA/exec',{
                  method:'POST',body:dest,credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)
                });
                if(!r.ok)throw Error();
                const data=await r.json();
                if(id!==seq||norm(address())!==key||mode.value!=='auto')return;
                if(!Number.isFinite(data.meters)||data.meters<0||!data.matched)throw Error();
                mi.value=String(Math.ceil(data.meters/1609.344*100)/100);
                route='Google Maps • '+data.matched+' • ';
              }catch(e){
                if(id!==seq)return;
                route='Route unconfirmed. ';
              }
              if(id===seq){pending=false;renderSummary()}
            },950);
          }
        }
        
      }
      renderSummary();
    }

    ship.addEventListener('input',()=>{reset(ship.value.trim()?'auto':'pickup');lookup()});
    bill.addEventListener('input',()=>{if(!ship.value.trim()){if(mode.value==='saved'&&saved?.mode==='auto')reset('auto');if(mode.value==='auto')lookup()}});
    mode.onchange=()=>{cancel();if(mode.value==='auto'&&!mi.value)lookup();else renderSummary()};
    mi.oninput=()=>{cancel();renderSummary()};
    rush.onchange=()=>renderSummary();
    why.oninput=update;
    fee.addEventListener('input',()=>{cancel();mode.value='manual';update()},true);
    const customer=window.getCustomer;
    window.getCustomer=function(){
      const c=customer.apply(this,arguments);
      if(mode.value==='saved'){if(saved)c.deliveryTerms=saved;}
      else c.deliveryTerms={mode:mode.value,miles:mode.value==='auto'&&mi.value?Number(mi.value):null,rush:mode.value==='auto'&&rush.checked,reason:mode.value==='manual'?why.value.trim():''};
      return c;
    };
    const clear=window.doNewQuote;
    window.doNewQuote=function(){reset('pickup');return clear.apply(this,arguments)};
    for(const name of ['loadIntoBuilder','copyToNewQuote']){
      const original=window[name];if(!original)continue;
      window[name]=function(id){
        const q=getSavedQuotes().find(x=>String(x.id)===String(id));
        if(!q)return original.apply(this,arguments);
        const result=original.apply(this,arguments);
        reset('saved');saved=q.customer?.deliveryTerms||null;
        fee.value=String(q.delivery??q.customer?.delivery??0);
        if(saved?.mode==='auto'){mi.value=saved.miles??'';rush.checked=!!saved.rush}
        renderSummary();return result;
      };
    }
    for(const name of ['showQuote','showInvoice','newQuote']){
      const original=window[name];
      window[name]=function(existing){
        if(!existing&&lines.length){
          update();
          if(blocked){showToast(blocked,'#a34d14');panel.scrollIntoView({block:'center'});return}
        }
        const result=original.apply(this,arguments);
        if(name==='showQuote'&&Number(fee.value)===0&&(mode.value==='auto'||(mode.value==='saved'&&saved?.mode==='auto'))){
          const box=document.querySelector('#qp-content .qp-notes-content');
          if(box)for(const node of box.childNodes)if(node.nodeType===3)node.data=node.data.replace('Available — delivery charges will be quoted separately if needed.','Free standard delivery');
        }
        return result;
      };
    }
    reset(ship.value||fee.value?'saved':'pickup');update();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
