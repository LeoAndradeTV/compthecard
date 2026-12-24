// Practice version only: loaded before the game by tools/build_preview.mjs, never part of site/.
// Pretends days are passing (by shifting the clock) and deals fresh sets of eight from cards already released.
(()=>{
const OFF='ctc-preview-day',RealDate=Date,get=()=>{try{return +localStorage.getItem(OFF)||0}catch(e){return 0}},off=get();
window.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[RealDate.now()+off*864e5]))}static now(){return RealDate.now()+off*864e5}};
const et=n=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(RealDate.now()+n*864e5);
const src=window.DAYS,all=Object.values(src).flatMap(d=>d.cards),real=Object.keys(src).sort().pop();
function deal(day){
  if(day===real)return src[real].cards;
  let a=+day.replace(/-/g,'');const r=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
  const pool=all.slice(),n={},out=[];
  while(out.length<8){const c=pool.splice(Math.floor(r()*pool.length),1)[0];if((n[c.g]||0)<3){n[c.g]=(n[c.g]||0)+1;out.push(c)}}
  return out;
}
window.DAYS={};
for(const n of [off-1,off])window.DAYS[et(n)]={asOf:src[real].asOf,cards:deal(et(n))};
// No scores are sent anywhere: the end screen draws its estimated curve.
const realFetch=window.fetch;
window.fetch=(u,...a)=>String(u).startsWith('/api/scores')?Promise.resolve(new Response('{"total":0}',{headers:{'content-type':'application/json'}})):realFetch(u,...a);

const go=n=>{try{localStorage.setItem(OFF,off+n)}catch(e){}location.reload()};
// Play n days with a decent but imperfect eye, using the game's own XP and achievement rules.
function simulate(n){
  const nice=v=>v<100?Math.max(1,Math.round(v)):v<1000?Math.round(v/5)*5:v<10000?Math.round(v/50)*50:v<100000?Math.round(v/500)*500:Math.round(v/5000)*5000;
  const p=CTC.parse(localStorage.getItem(CTC.PROGRESS_KEY))||CTC.create();
  let k={last:null,cur:0,best:0};try{k=JSON.parse(localStorage.getItem('ctc-streak'))||k}catch(e){}
  const start=k.last===et(off)?1:0;
  for(let i=start;i<start+n;i++){
    const day=et(off+i);if(p.cur&&p.cur.day===day&&p.cur.cards.length)p.cur=null;
    for(const c0 of deal(day)){
      const c={...c0,v:nice(c0.v)},z=Math.sqrt(-2*Math.log(1-Math.random()))*Math.cos(2*Math.PI*Math.random());
      const guess=nice(c.v*Math.exp(z*.75)),raw=Math.round(1000*Math.max(0,1-Math.abs(Math.log(guess/c.v))/Math.log(5))),hints=Math.random()<.15?1:0;
      CTC.addCard(p,day,c,{guess,raw,pts:Math.round(raw*(hints?.75:1)),hints});
    }
    k.cur=k.last===et(off+i-1)?k.cur+1:1;k.last=day;k.best=Math.max(k.best,k.cur);
    CTC.addGame(p,day,k);
  }
  localStorage.setItem(CTC.PROGRESS_KEY,JSON.stringify(p));localStorage.setItem('ctc-streak',JSON.stringify(k));
  go(start+n);
}
addEventListener('DOMContentLoaded',()=>{
  const e=document.createElement('section');e.className='prv band';
  e.innerHTML=`<style>.prv{background:#1b2a5e;color:#fff;padding-block:12px;font-size:14px}.prv .wrap{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.prv p{margin:0 auto 0 0;flex-basis:100%}.prv button{min-height:44px;padding:0 13px;border-radius:8px;border:1px solid rgba(255,255,255,.45);background:transparent;color:#fff;font-weight:500;font-size:14px}.prv button:hover{border-color:#fff}@media(min-width:900px){.prv p{flex-basis:auto}}</style>
  <div class="wrap"><p><b>Practice version</b>, day ${off+1}. Not live. These buttons won't be on the site.</p><button id="pvNext">Next day</button><button id="pvSkip">Miss a day</button><button id="pv30">Auto-play 30 days</button><button id="pvReset">Start over</button></div>`;
  document.body.prepend(e);
  document.getElementById('pvNext').onclick=()=>go(1);
  document.getElementById('pvSkip').onclick=()=>go(2);
  document.getElementById('pv30').onclick=()=>simulate(30);
  document.getElementById('pvReset').onclick=()=>{for(const k of [OFF,'ctc-progress','ctc-streak','dailycomps-v2'])localStorage.removeItem(k);location.reload()};
});
})();
