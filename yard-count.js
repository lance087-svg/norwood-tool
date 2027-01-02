// Detect continuous dark joints in a straight-on, tightly framed lumber bundle.
function seams(profile){
  const n=profile.length, radius=Math.max(3,Math.round(n/65)), candidates=[];
  for(let i=radius;i<n-radius;i++){
    let left=0,right=0;
    for(let j=1;j<=radius;j++){left+=profile[i-j];right+=profile[i+j]}
    const score=Math.min(left,right)/radius-profile[i];
    if(score>12)candidates.push({i,score});
  }
  const cuts=[];
  for(const {i} of candidates.sort((a,b)=>b.score-a.score)){
    if(cuts.every(k=>Math.abs(k-i)>radius))cuts.push(i);
  }
  const edges=[0,...cuts.sort((a,b)=>a-b),n];
  const gaps=edges.slice(1).map((v,i)=>v-edges[i]);
  const median=[...gaps].sort((a,b)=>a-b)[Math.floor(gaps.length/2)];
  if(!cuts.length||gaps.some(v=>v<median*.52||v>median*1.55))return [];
  return gaps.map((v,i)=>edges[i]+v/2);
}
function stackDots({data,width,height}){
  const xs=new Float32Array(width),ys=new Float32Array(height);
  for(let y=0,k=0;y<height;y++)for(let x=0;x<width;x++,k+=4){
    const l=(data[k]+2*data[k+1]+data[k+2])/4;
    xs[x]+=l/height;ys[y]+=l/width;
  }
  const cols=seams(xs),rows=seams(ys);
  return rows.flatMap(y=>cols.map(x=>({x,y})));
}