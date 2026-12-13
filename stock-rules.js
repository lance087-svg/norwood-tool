/* Shared by Norwood's catalog, customer stock page and Stock List.
   Classifying a listing must never change the underlying inventory. */
(function(root){
  'use strict';
  function kind(d) {
    if (d.isSalvage || d.type === 'salvage' || d.salvageType || /^SALVAGE-/i.test(d.sku || '')) return 'salv';
    const t = (d.description || d.title || '').toLowerCase();
    const cat = String(d.category || '').toUpperCase();
    const sku = String(d.sku || d._id || '').toUpperCase();
    const type = String(d.doorType || '').toUpperCase();
    // Explicit non-door inventory takes precedence, including "door shims".
    if (/^(LB|HW|MW|LUMBER|HARDWARE|MILLWORK|SUPPLIES|FASTENERS|TRIM)$/.test(cat)
        || /^(HW|LB|MW)-/.test(sku)
        || /\b(nails?|screws?|shims?|anchors?|mower|drive pins|fasteners?)\b/.test(t) || /\b(casing|baseboard|mou?lding)\b/.test(t) && !/pre-?hung|fiberglass|\bslab\b/.test(t)) return 'supply';
    const label = t.replace(/\binterior (?:gril+e?s?|blinds?|view|side|finish|trim|color)\b/g,'');
    if (/\binterior\b|\bbi[ -]?fold\b|\bcloset door\b/.test(label) && !/\bexterior\b/.test(label)) return 'int';
    if (/\bexterior\b|\bpatio\b|\bentry door\b/.test(label)) return 'ext';
    if (/^DR-(INT|BI)(-|$)/.test(sku) || /^(INT|BI|INTERIOR)$/.test(type) || /^INTERIOR/.test(cat)) return 'int';
    if (/^DR-EXT(-|$)/.test(sku) || /^(EXT|EXTERIOR)$/.test(type) || /^EXTERIOR/.test(cat)) return 'ext';
    if (/\bfiberglass\b/.test(t) && /\bdoor|pre-?hung/.test(t)) return 'ext';
    if (/^DR-/.test(sku) || cat === 'DR' || /\b(door|doors|slab|pre-?hung)\b/.test(t)) return 'other';
    return 'supply';
  }
  function available(d) {
    return !d.removed && !d.sold && d.websiteHidden !== true &&
      parseInt(kind(d)==='salv'?d.qty:d.qoh,10)>0 && !!String(d.description || d.title || '').trim();
  }
  // Only compare explicit nominal pairs. No derived frame/rough opening allowances.
  function normalize(value) {
    return String(value || '').toLowerCase()
      .replace(/\b([1-8])\/(1[01]|[0-9])\s*[x×]\s*([6-9])\/(1[01]|[0-9])\b/g,(_,a,b,c,d)=>' '+(a*12+Number(b))+'x'+(c*12+Number(d))+' ')
      .replace(/\b(\d{2,3})\s*(?:["″”]|inches|inch|in\.?)?\s*(?:w(?:ide)?)?\s*(?:[x×]|by)\s*(\d{2,3})(?!\d)\s*["″”]?/g,' $1x$2 ')
      .replace(/\b([1-8])\/(1[01]|\d)\b/g,(_,a,b)=>a*12+Number(b))
      .replace(/["″”]/g,'').replace(/\bhalf[ -]?light\b/g,'half lite')
      .replace(/(\d|half)[- ]lite\b/g,'$1 lite').replace(/(\d)[ -]panel\b/g,'$1 panel')
      .replace(/\s+/g,' ').trim();
  }
  function test(query) {
    const small=String(query||'').trim().replace(/^([1-6])(\d)(68|80)$/,(_,ft,inch,h)=>ft+'/'+inch+' x '+h[0]+'/'+h[1]);
    const terms=normalize(small).split(' ').filter(Boolean);
    return function(value) {
      const s=normalize(value);
      return terms.every(term => /^\d{2,3}x\d{2,3}$/.test(term) ? s.split(' ').includes(term) : s.includes(term));
    };
  }
  root.NorwoodStock = {kind,available,test};
})(typeof window !== 'undefined'?window:globalThis);
