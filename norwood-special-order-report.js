/* Counter reference and invoice detail. No changes to line pricing or saved records. */
(function () {
  'use strict';
  function group(line) {
    if (line.category==='Special Order') {
      if (line.vendorQuoteSource) return 'Imported vendor quote';
      if (line.doorSpec) return 'Custom item with door specs';
      return 'Other custom / unclassified';
    }
    if (line.sku==='SO-DOOR') return line.category==='Interior Doors'?'Interior door orders':line.category==='Exterior Doors'?'Exterior door orders':'Other door orders';
    return '';
  }

  function addDetail() {
    const chart=document.getElementById('cat-chart');
    if (!chart || !chart.parentElement || !chart.parentElement.parentElement) return;
    const panel=document.createElement('section');
    panel.className='panel'; panel.style.marginBottom='20px';
    panel.innerHTML='<div class="ph">Special orders &amp; custom work</div><div class="pb"><div class="so-summary"></div><p style="font-size:12px;color:#615640;margin:10px 0 0">The first group breaks down the Special Order category. The second shows dedicated special-order door lines already counted in their door categories. A custom entry or imported quote alone does not prove how it was sourced. Amounts are line sales before tax, delivery and order discounts.</p></div>';
    chart.parentElement.parentElement.after(panel);
    const format=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
    function render(){
      if(typeof getFilteredQuotes!=='function')return;
      const buckets=new Map();
      for(const invoice of getFilteredQuotes(document.getElementById('report-range').value)){
        for(const l of invoice.lines||[]){
          const label=group(l);
          if(!label)continue;
          const prev=buckets.get(label)||{n:0,sales:0};
          prev.n++;prev.sales+=(Number(l.retail)||0)*(Number(l.qty)||1);
          buckets.set(label,prev);
        }
      }
      function rows(title,labels){
        let sum=0, count=0;
        const html=labels.map(k=>{
          const a=buckets.get(k); if(!a)return '';
          sum+=a.sales;count+=a.n;
          return '<tr><td style="padding:5px 0">'+k+'</td><td style="text-align:right">'+a.n+'</td><td style="text-align:right">'+format.format(a.sales)+'</td></tr>';
        }).join('');
        return '<tbody><tr style="background:#f5f3ea;font-weight:bold"><td style="padding:7px 0">'+title+'</td><td style="text-align:right">'+count+'</td><td style="text-align:right">'+format.format(sum)+'</td></tr>'+html+'</tbody>';
      }
      // Fixed labels and numeric aggregates only. No customer or product strings are rendered.
      panel.querySelector('.so-summary').innerHTML='<table style="width:100%;font-size:13px;border-collapse:collapse"><thead><tr><th style="text-align:left">Source</th><th style="text-align:right">Lines</th><th style="text-align:right">Sales</th></tr></thead>'+
        rows('Special Order category',['Imported vendor quote','Custom item with door specs','Other custom / unclassified'])+
        rows('Special-order doors in other categories',['Interior door orders','Exterior door orders','Other door orders'])+'</table>';
    }
    new MutationObserver(render).observe(chart,{childList:true});
    if(chart.children.length)render();
  }
  function setup(){
    // The vendor lookup moves to a separate window. Keep this reference with the door fields.
    const category=document.querySelector('#sodoor-modal .modal #sod-category');
    const grid=category && category.closest('.fg')?.parentElement;
    if(grid && grid.closest('#sodoor-modal') && !document.getElementById('ns-entry-retail')){
      const help=document.createElement('details');
      help.id='ns-entry-retail';help.style.cssText='padding:12px;margin-bottom:12px;border:1px solid #c5d9df;border-radius:8px;background:#f5fbfd';
      help.innerHTML='<summary style="cursor:pointer;font-weight:700;color:#134570">Fiberglass entry door prices &amp; upgrades</summary>'+
        '<p style="font-size:13px;margin:10px 0">Wood jamb and inswing included. Add $60 for outswing, $100 for a composite jamb or $160 for both.</p>'+
        '<div style="overflow:auto"><table style="width:100%;font-size:13px;text-align:right"><thead><tr><th style="text-align:left">Door</th><th>Base</th><th>Out</th><th>Composite</th><th>Both</th></tr></thead><tbody>'+
        [['Six-panel',229],['Clear half-lite',289],['Craftsman clear',349]].map(([name,p])=>'<tr><td style="text-align:left">'+name+'</td>'+[0,60,100,160].map(d=>'<td>$'+(p+d)+'</td>').join('')+'</tr>').join('')+
        '</tbody></table></div><p style="font-size:13px;margin:10px 0">Clear half-lite stock width is 32″ (2/8). Confirm 36″ (3/0) and other widths. Reference only. Check the final quote price before sending.</p>'+
        '<a href="https://www.norwoodsupply.com/special-order.html?style=six" target="_blank" rel="noopener">Open customer comparison ↗</a>';
      grid.before(help);
    }
    if(!document.querySelector('.so-summary'))addDetail();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup();
})();