'use strict';
const $=id=>document.getElementById(id);
const canvas=$('canvas'),ctx=canvas.getContext('2d'),original=document.createElement('canvas');
let store,rows=[],photo='',dots=[],corner=null,selecting=true,revision=0;
function report(t){$('result').textContent=t}
function uncheck(){$('verify').checked=false;revision++}
function suggest(q,msg){uncheck();$('qty').value=q;$('hint').textContent=msg}
function render(){
  ctx.drawImage(original,0,0);
  const r=Math.max(3,canvas.width/85);
  for(const p of corner?[corner]:dots){
    ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);ctx.fillStyle='#ffce22';ctx.fill();
    ctx.lineWidth=r/3;ctx.strokeStyle='#182739';ctx.stroke();
  }
}
function reset(grid){
  corner=null;dots=[];selecting=grid;render();
  suggest('',grid?'Tap the top left corner of the stack.':'Tap each board end or enter a total.');
}
$('grid').onclick=()=>reset(true);
$('manual').onclick=()=>reset(false);
canvas.onclick=e=>{
  if($('fields').disabled)return;
  const box=canvas.getBoundingClientRect(),ratio=canvas.width/box.width;
  const p={x:Math.floor((e.clientX-box.left)*ratio),y:Math.floor((e.clientY-box.top)*ratio)};
  if(selecting){
    if(!corner){corner=p;render();suggest('','Now tap the bottom right corner.');return}
    const {x,y}=corner;
    if(p.x-x<30||p.y-y<30){reset(true);return}
    dots=stackDots(original.getContext('2d').getImageData(x,y,p.x-x,p.y-y)).map(d=>({x:x+d.x,y:y+d.y}));
    corner=null;selecting=false;
  }else{
    const i=dots.findIndex(d=>Math.hypot(d.x-p.x,d.y-p.y)<canvas.width/52);
    if(i<0)dots.push(p);else dots.splice(i,1);
  }
  render();suggest(dots.length||'',dots.length?'Suggested '+dots.length+' pieces. Check the dots.':'No clear grid. Tap each board end or type the count.');
};
function clearImage(){
  photo='';$('preview').hidden=true;$('camera').value=$('file').value='';suggest('','');
}
$('remove').onclick=clearImage;
$('camera').onchange=$('file').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  clearImage();report('Preparing photo…');$('fields').disabled=true;
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();
    const scale=Math.min(1,1440/Math.max(img.width,img.height));
    canvas.width=original.width=Math.round(img.width*scale);
    canvas.height=original.height=Math.round(img.height*scale);
    original.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    for(let quality=.82;quality>.2;quality-=.14){
      photo=original.toDataURL('image/jpeg',quality);if(photo.length<800000)break;
    }
    if(photo.length>=800000||photo.length<50)throw Error();
    $('preview').hidden=false;reset(true);report('');
  }catch{clearImage();report('Cannot read photo. Try a smaller JPEG.')}
  finally{URL.revokeObjectURL(url);$('fields').disabled=false}
};
const options={expectedInputs:[{type:'text',languages:['en']},{type:'image'}]};
if(window.LanguageModel)LanguageModel.availability(options).then(s=>{$('ai').hidden=s!=='available'}).catch(()=>{});
$('ai').onclick=async()=>{
  const rev=revision;
  let model;
  $('ai').disabled=true;$('hint').textContent='Checking visible ends…';
  try{
    model=await LanguageModel.create(options);
    const answer=(await model.prompt([{role:'user',content:[{type:'text',value:'Count visible lumber board ends only. Return just a positive integer or unknown if unclear.'},{type:'image',value:original}]}])).trim();
    if(rev!==revision)return;
    if(!/^[1-9]\d{0,5}$/.test(answer))throw Error();
    reset(false);suggest(answer,'AI estimate. Verify before saving.');
  }catch{if(rev===revision)reset(true)}
  finally{model?.destroy();$('ai').disabled=false}
};
function show(){
  const seen=new Set(),q=$('search').value.toLowerCase();
  const list=rows.filter(r=>{
    const k=JSON.stringify([r.name,r.place]).toLowerCase();
    if(seen.has(k)||!k.includes(q))return false;
    seen.add(k);return true;
  });
  $('cards').replaceChildren(...list.map(r=>yardCard(r,store)));
  if(!list.length)$('cards').textContent='No matching counts yet.';
}
$('search').oninput=show;
for(const id of ['qty','product','place','who'])$(id).oninput=uncheck;
$('entry').onsubmit=async e=>{
  e.preventDefault();
  if($('fields').disabled)return;
  const val=id=>$(id).value.trim();
  const row={name:val('product'),by:val('who'),place:val('place'),qty:Number(val('qty')),photo,time:Date.now()};
  if(!row.name||!row.by||!row.place||!val('qty')||!Number.isInteger(row.qty)||row.qty<0||!$('verify').checked)return report('Check the product, name, location and total.');
  $('fields').disabled=true;report('Waiting for server confirmation. Keep this screen open.');
  revision++;
  try{
    await store.save(row);
    report('Saved '+row.qty+' · '+row.name+' · '+yardDate(row.time));
    $('product').value=$('place').value=$('search').value='';clearImage();show();
    try{localStorage.setItem('yardName',row.by)}catch{}
  }catch{report('Save failed. Check connection and retry.')}
  finally{$('fields').disabled=false}
};
async function openSheet(){
  const key=location.hash.slice(1);
  if(!/^[a-f0-9]{64}$/.test(key))return $('msg').textContent='Ask the office for the complete Yard Inventory link.';
  firebase.initializeApp(firebaseConfig);
  store=await yardStore(firebase.firestore(),key);
  const items=await store.catalog();
  if(!items)return $('msg').textContent='Unknown count sheet. Ask the office for the current link.';
  $('products').replaceChildren(...items.map(v=>new Option(v,v)));
  try{$('who').value=localStorage.getItem('yardName')||''}catch{}
  $('sheet').hidden=false;
  store.watch((list,cached)=>{rows=list;show();$('msg').textContent=cached?'Waiting for current counts…':''},()=>$('msg').textContent='Counts unavailable. Reload before relying on totals.');
}
window.onhashchange=()=>location.reload();
openSheet().catch(()=>$('msg').textContent='Cannot open counts. Check your connection and yard link.');
