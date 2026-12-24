// XP, levels and achievements for Comp the Card. Rules only: no page code in here, so Node can test it
// (tools/test_progress.mjs). Progress lives in this browser, under PROGRESS_KEY.
//
// How it runs: the page calls addCard() for every locked guess and addGame() once all of the day's cards are in.
// Both add to plain counters in p.s, and an achievement unlocks when its counter reaches its goal.
// An achievement's id is "<counter>-<goal>". Ids are what players' saves hold, so never rename a counter or
// change a goal once it's live: add a new achievement instead.
(root=>{
const PROGRESS_KEY='ctc-progress';

/* ---------- XP and levels ---------- */
const XP={game:100,perPoints:10,bullseye:20};
// Streak multiplier: +0.1 for each day in a row up to x2 on day 11, then jumps at the long milestones.
const STREAK_STEPS=[[365,3],[100,2.5],[30,2.25]];
const mult=days=>{for(const [d,m] of STREAK_STEPS)if(days>=d)return m;return Math.min(20,10+Math.max(0,days-1))/10};
const levelCost=l=>400+150*(l-1);              // XP to go from level l to l+1
const levelStart=l=>400*(l-1)+75*(l-1)*(l-2);  // total XP at which level l begins
function levelInfo(xp){
  let l=1;while(xp>=levelStart(l+1))l++;
  return{level:l,into:xp-levelStart(l),need:levelCost(l),title:LEVEL_TITLES.filter(t=>l>=t[0]).pop()[1]};
}
const LEVEL_TITLES=[[1,'Pack opener'],[5,'Binder builder'],[10,'Set chaser'],[15,'Show regular'],[20,'Card flipper'],[25,'Shop owner'],[30,'Senior grader'],[40,'Auction regular'],[50,'Vault keeper'],[75,'Hobby legend'],[100,'Living price guide']];

/* ---------- achievements ---------- */
// Tier: 1 common, 2 uncommon, 3 rare, 4 grail.
const TIERS=[null,{name:'Common',xp:50},{name:'Uncommon',xp:150},{name:'Rare',xp:400},{name:'Grail',xp:1000}];
const GROUPS=[['games','Games played'],['streaks','Streaks'],['scores','Scores'],['bulls','Bullseyes'],['hints','Hints'],['sp','Sports'],['pk','Pokémon'],['mg','Magic'],['op','One Piece'],['ms','Other cards'],['grades','Grades and eras'],['money','Big money'],['steady','Consistency'],['levels','Levels'],['secret','Secret']];
const ACH=[];
const num=n=>n.toLocaleString('en-US');
// chain(group, counter, describe, [[goal, tier, name], ...])
const chain=(group,stat,desc,rows,secret)=>{for(const [goal,tier,name] of rows)ACH.push({id:stat+'-'+goal,group,stat,goal,tier,name,desc:typeof desc==='function'?desc(goal):desc,secret:!!secret})};

chain('games','games',n=>n===1?'Finish your first daily game':`Finish ${num(n)} daily games`,[[1,1,'Fresh Pack'],[3,1,'Cracking Wax'],[5,1,'Top Loader'],[10,1,'Binder Started'],[25,2,'Shop Regular'],[50,2,'Booster Box'],[100,2,'Century Club'],[150,3,'Show Circuit'],[200,3,'Case Breaker'],[250,3,'Repeat Customer'],[365,3,'Full Calendar'],[500,4,'Hobby Lifer'],[1000,4,'Hall of Fame']]);

chain('streaks','streak',n=>`Play ${n} days in a row`,[[2,1,'Back to Back'],[3,1,'Hat Trick'],[5,1,'High Five'],[7,1,'Full Week'],[10,2,'Double Digits'],[14,2,'Two-Week Hold'],[21,2,'Hot Hand'],[30,2,'Monthly Subscriber'],[60,3,'Diamond Hands'],[100,3,'Triple Digits'],[150,3,'Unbroken Seal'],[200,3,'Factory Sealed'],[300,4,'Never Missed a Mail Day'],[365,4,'Year in the Case'],[500,4,'Untouchable']]);
chain('streaks','comeback','Come back and finish a game after losing a streak',[[1,1,'Relisted']]);
chain('streaks','weekend',n=>n===1?'Play a Saturday and the Sunday after it':`Play both days of ${n} weekends`,[[1,1,'Card Show Weekend'],[10,2,'Convention Season']]);

chain('scores','best',n=>`Score ${num(n)} or more in one day`,[[2000,1,'On the Board'],[3000,1,'Warming Up'],[4000,1,'Fair Market'],[4500,1,'Above Comps'],[5000,2,'Sharp Eye'],[5500,2,"Dealer's Eye"],[6000,2,'Expert Appraiser'],[6500,3,'Auction House'],[7000,3,'Walking Price Guide'],[7250,4,'Museum Piece'],[7500,4,'Pristine 10']]);
chain('scores','points',n=>`Score ${num(n)} points in total`,[[10000,1,'Pocket Change'],[25000,1,'Stacking Up'],[50000,1,'Bulk Box'],[100000,2,'Six Figures'],[250000,2,'Quarter Million'],[500000,3,'Half a Million'],[1000000,3,'Seven Figures'],[2000000,4,'Private Sale']]);
chain('scores','over4000',n=>`Score 4,000 or more on ${n} days`,[[5,1,'Solid Comps'],[10,1,'Reliable Buyer'],[25,2,'Trusted Seller'],[50,2,'Five-Star Feedback'],[100,3,'Market Maker']]);
chain('scores','over5000',n=>`Score 5,000 or more on ${n} days`,[[3,2,'Not a Fluke'],[10,2,'Quick Study'],[25,3,'Trade Night Boss'],[50,3,'Price Setter']]);
chain('scores','over6000',n=>`Score 6,000 or more on ${n} days`,[[3,2,'Sharp Dealer'],[10,3,'Head Appraiser'],[25,4,'Master Appraiser']]);
chain('scores','over7000',n=>`Score 7,000 or more on ${n} days`,[[3,4,'Gem Rate'],[10,4,'Black Label']]);

chain('bulls','bulls',n=>n===1?'Land your first bullseye':`Land ${n} bullseyes`,[[1,1,'Dead Center'],[5,1,'Good Eye'],[10,1,'Steady Aim'],[25,2,'Well Centered'],[50,2,'Sharp Corners'],[100,3,'Clean Edges'],[250,3,'Flawless Surface'],[500,4,'Pack Fresh Perfection']]);
chain('bulls','daybulls',n=>`Land ${n} bullseyes in one day`,[[2,1,'Double Hit'],[3,2,'Triple Hit'],[4,3,'Hot Pack'],[5,3,'Hot Box'],[6,4,'God Pack']]);
chain('bulls','bullrun',n=>`Land ${n} bullseyes in a row`,[[2,1,'Consecutive Serials'],[3,2,'On Fire'],[5,4,'Sequential Slabs']]);
chain('bulls','exact',n=>n===1?'Score a full 1,000 on a card':`Score a full 1,000 on ${n} cards`,[[1,2,'To the Dollar'],[5,2,'Price Tag'],[10,3,'Inside Information'],[25,4,'Mind Reader']]);

chain('hints','nohint',n=>n===1?'Finish a day without using a hint':`Finish ${n} days without using a hint`,[[1,1,'From Memory'],[5,1,'No Help Needed'],[10,2,'Old School'],[25,2,'Gut Instinct'],[50,3,'Photographic Memory'],[100,3,'Pure Knowledge']]);
chain('hints','bestnohint',n=>`Score ${num(n)} or more in one day without a hint`,[[5000,2,'Raw Talent'],[6000,3,'Unassisted']]);
chain('hints','bull3h','Land a bullseye after using all three hints',[[1,1,'Better Late']]);
chain('hints','hints',n=>`Use ${n} hints`,[[25,1,'Curious Collector'],[100,2,'Hobby Historian']]);

const KIND={sp:'Sports',pk:'Pokémon',mg:'Magic',op:'One Piece'};
const kind=(g,cards,bulls,sweep)=>{
  chain(g,'cards_'+g,n=>`Price ${n} ${KIND[g]} cards`,cards);
  chain(g,'bulls_'+g,n=>n===1?`Land a bullseye on a ${KIND[g]} card`:`Land ${n} bullseyes on ${KIND[g]} cards`,bulls);
  chain(g,'sweep_'+g,`Score 700 or more on every ${KIND[g]} card in a day that has at least two`,[[1,2,sweep]]);
};
kind('sp',[[10,1,'Rookie Season'],[50,1,'Starting Lineup'],[100,2,'All-Star'],[250,3,'MVP Season'],[500,3,'First Ballot']],[[1,1,'On the Scoreboard'],[10,2,'Go-To Scorer'],[25,2,'Clutch Gene'],[50,3,'Franchise Player'],[100,4,'Greatest of All Time']],'Clean Sweep');
kind('pk',[[10,1,'New Trainer'],[50,1,'Tall Grass'],[100,2,'Gym Challenger'],[250,3,'Elite Collector'],[500,3,'Region Champion']],[[1,1,'Critical Hit'],[10,2,'Super Effective'],[25,2,'Holo Bleed'],[50,3,'Shadowless'],[100,4,'First Edition']],'Full Party');
kind('mg',[[5,1,'Opening Hand'],[25,1,'Untapped'],[50,2,'Draft Night'],[100,2,'Commander'],[250,3,'Reserved List']],[[1,1,'Direct Damage'],[5,2,'Mana Curve'],[15,2,'Combo Player'],[30,3,'Power Nine']],'Two-Card Combo');
kind('op',[[5,1,'Setting Sail'],[25,1,'Grand Voyage'],[50,2,'Ship Shape'],[100,2,'Seasoned Pirate'],[250,3,'Captain of the Fleet']],[[1,1,'Wanted Poster'],[5,2,'Bounty Rising'],[15,2,'Treasure Map'],[30,3,'Manga Rare']],'All Hands on Deck');
chain('ms','cards_ms',n=>n===1?'Price a card from outside the big four categories':`Price ${n} cards from outside the big four categories`,[[1,1,'Off the Beaten Path'],[10,2,'Oddball Collector']]);
chain('ms','bulls_ms','Land a bullseye on a card from outside the big four categories',[[1,2,'Hidden Gem']]);

chain('grades','psa10',n=>`Price ${n} PSA 10 cards`,[[10,1,'Ten Tens'],[50,2,'Slab Stack'],[100,2,'Registry Set']]);
chain('grades','bulls_graded',n=>`Land ${n} bullseyes on graded cards`,[[5,1,'Cracked the Case'],[25,2,"Grader's Loupe"],[75,3,'Population Report']]);
chain('grades','bulls_raw',n=>`Land ${n} bullseyes on ungraded cards`,[[5,1,'Raw Deal'],[25,2,'Penny Sleeve Pro'],[75,3,'Sleeper Spotter']]);
chain('grades','vintage',n=>`Price ${n} cards from before 2000`,[[10,1,'Attic Find'],[50,2,'Shoebox Treasure'],[150,3,'Time Capsule']]);
chain('grades','bulls_vintage',n=>n===1?'Land a bullseye on a card from before 2000':`Land ${n} bullseyes on cards from before 2000`,[[1,1,'Old Soul'],[10,2,'Bubble Gum Stain'],[25,3,'Vintage Authority']]);
chain('grades','bulls_modern',n=>`Land ${n} bullseyes on cards from 2010 or later`,[[10,1,'New Release'],[50,2,'Modern Master'],[150,3,'Release Day Legend']]);

chain('money','bulls_big',n=>n===1?'Land a bullseye on a card worth $1,000 or more':`Land ${n} bullseyes on cards worth $1,000 or more`,[[1,2,'High Roller'],[5,2,'Whale Watcher'],[15,3,'Big Ticket']]);
chain('money','bulls_cheap',n=>n===1?'Land a bullseye on a card worth under $50':`Land ${n} bullseyes on cards worth under $50`,[[1,1,'Dollar Bin Digger'],[5,2,'Bargain Hunter'],[15,3,'Budget Boss']]);
chain('money','value',n=>`Price $${num(n)} worth of cards`,[[50000,1,'Insured Shipping'],[100000,1,'Safe Deposit Box'],[500000,2,'Armored Truck'],[1000000,3,'Million Dollar Collection']]);

chain('steady','nozero',n=>n===1?'Score points on every card in a day':`Score points on every card on ${n} days`,[[1,1,'No Duds'],[10,1,'Complete Page'],[25,2,'No Filler'],[50,3,'All Killer']]);
chain('steady','floor350','Score 350 or more on every card in a day',[[1,2,'Even Print Run']]);
chain('steady','floor700','Score 700 or more on every card in a day',[[1,4,'Perfectly Centered']]);
chain('steady','hot4000',n=>`Score 4,000 or more ${n} games in a row`,[[3,2,'Consistent Seller'],[7,3,'Price Memory']]);
chain('steady','hot5000',n=>`Score 5,000 or more ${n} games in a row`,[[3,3,'In the Zone']]);
chain('steady','uprun',n=>`Beat your previous score ${n} games in a row`,[[3,2,'Trending Up']]);
chain('steady','record',n=>`Beat your own best score ${n} times`,[[5,2,'New Record Sale']]);

chain('levels','level',n=>`Reach level ${n}`,[[5,1,'Leveling Up'],[10,1,'Into Double Digits'],[15,1,'Serious Hobbyist'],[20,2,'Known at the Shop'],[25,2,'Quarter Century'],[30,2,'Dealer Badge'],[40,3,'Industry Insider'],[50,3,'Halfway to Legend'],[75,4,'Household Name'],[100,4,'One of One']]);

const secret=(stat,desc,tier,name)=>chain('secret',stat,desc,[[1,tier,name]],true);
secret('d_newyear',"Play on New Year's Day",2,'New Year, New Grails');
secret('d_valentine',"Play on Valentine's Day",2,'Love of the Hobby');
secret('d_pokemon','Play on Pokémon Day, February 27',2,'Happy Birthday, Pikachu');
secret('d_halloween','Play on Halloween',2,'Trick or Trade');
secret('d_christmas','Play on Christmas Day',2,'Cards Under the Tree');
secret('d_friday13','Play on a Friday the 13th',2,'Cursed Pull');
secret('zero','Score zero on a card',1,'Damaged in Shipping');
secret('million','Guess $1,000,000 or more on a card',1,'Moon Price');
secret('steal','Guess $1 on a card worth $1,000 or more',1,'Garage Sale Offer');
secret('allhints','Use every hint on every card in a day',1,'Read the Whole Back');
secret('mirror','Finish with a score that reads the same backwards, like 4,224',3,'Error Card');

const ACH_BY=Object.fromEntries(ACH.map(a=>[a.id,a]));

/* ---------- saved progress ---------- */
// s: counters. a: {achievement id: day unlocked}. d: {day: [score, xp]}. cur: the day being played.
const create=()=>({v:1,xp:0,s:{level:1},a:{},d:{},last:null,cur:null});
function parse(text){try{const p=JSON.parse(text);if(p&&p.v===1&&p.s&&p.a&&p.d)return p}catch(e){}return null}
const bump=(p,k,n=1)=>{p.s[k]=(p.s[k]||0)+n};
const top=(p,k,v)=>{p.s[k]=Math.max(p.s[k]||0,v)};
const flag=(p,k)=>{p.s[k]=1};
const yearOf=c=>+(String(c.year||c.set).match(/\d{4}/)||[0])[0];

// Unlocks everything whose goal is met. Achievement XP can raise the level, which can unlock more, so repeat.
function unlock(p,day){
  const got=[];
  for(let again=true;again;){
    again=false;top(p,'level',levelInfo(p.xp).level);
    for(const a of ACH)if(!p.a[a.id]&&(p.s[a.stat]||0)>=a.goal){p.a[a.id]=day;p.xp+=TIERS[a.tier].xp;got.push(a.id);again=true}
  }
  if(p.cur)p.cur.got.push(...got);
  return got;
}
function openDay(p,day){if(!p.cur||p.cur.day!==day)p.cur={day,cards:[],got:[],game:null};return p.cur}

// One locked guess. raw: points before hints, pts: after hints, guess and c.v in dollars. Returns new achievement ids.
function addCard(p,day,c,{guess,raw,pts,hints}){
  const cur=openDay(p,day),bull=raw>=950,year=yearOf(c);
  cur.cards.push({g:c.g,raw,pts,hints});
  bump(p,'cards_'+c.g);bump(p,'value',c.v);
  if(hints)bump(p,'hints',hints);
  if(c.grade==='PSA 10')bump(p,'psa10');
  if(year&&year<2000)bump(p,'vintage');
  p.s.run=bull?(p.s.run||0)+1:0;
  if(bull){
    bump(p,'bulls');bump(p,'bulls_'+c.g);bump(p,c.grade?'bulls_graded':'bulls_raw');top(p,'bullrun',p.s.run);
    if(year&&year<2000)bump(p,'bulls_vintage');
    if(year>=2010)bump(p,'bulls_modern');
    if(c.v>=1000)bump(p,'bulls_big');
    if(c.v<50)bump(p,'bulls_cheap');
    if(hints===3)flag(p,'bull3h');
  }
  if(pts===1000)bump(p,'exact');
  if(raw===0)flag(p,'zero');
  if(guess>=1e6)flag(p,'million');
  if(guess<=1&&c.v>=1000)flag(p,'steal');
  return unlock(p,day);
}

const HOLIDAYS={'01-01':'d_newyear','02-14':'d_valentine','02-27':'d_pokemon','10-31':'d_halloween','12-25':'d_christmas'};
// The finished day. streak: {cur, best} with this day already counted. Returns new achievement ids.
function addGame(p,day,streak){
  const cur=openDay(p,day);if(cur.game)return[];
  const cs=cur.cards,total=cs.reduce((n,c)=>n+c.pts,0),bulls=cs.filter(c=>c.raw>=950).length,noHint=cs.every(c=>!c.hints);
  const low=Math.min(...cs.map(c=>c.pts)),st=p.s;
  // XP: the day's own XP is multiplied by the streak. Achievement XP is added flat, on top.
  const base=XP.game,score=Math.round(total/XP.perPoints),bull=bulls*XP.bullseye,m=mult(streak.cur),xp=Math.round((base+score+bull)*m);
  cur.game={total,base,score,bulls,bull,streak:streak.cur,mult:m,xp};
  p.xp+=xp;p.d[day]=[total,xp];

  const before=st.games||0;
  bump(p,'games');bump(p,'points',total);top(p,'streak',streak.best);
  if(before&&total>(st.best||0))bump(p,'record');
  top(p,'best',total);top(p,'daybulls',bulls);
  for(const n of [4000,5000,6000,7000])if(total>=n)bump(p,'over'+n);
  for(const n of [4000,5000]){const k='run'+n;st[k]=total>=n?(st[k]||0)+1:0;top(p,'hot'+n,st[k])}
  st.up=p.last&&total>p.last.total?(st.up||0)+1:0;top(p,'uprun',st.up);
  if(noHint){bump(p,'nohint');top(p,'bestnohint',total)}
  if(cs.every(c=>c.hints===3))flag(p,'allhints');
  if(low>0)bump(p,'nozero');
  if(low>=350)flag(p,'floor350');
  if(low>=700)flag(p,'floor700');
  for(const g of Object.keys(KIND)){const of=cs.filter(c=>c.g===g);if(of.length>=2&&of.every(c=>c.pts>=700))flag(p,'sweep_'+g)}
  if(before&&streak.cur===1)flag(p,'comeback');
  const [y,mo,d]=day.split('-').map(Number),t=Date.UTC(y,mo-1,d),dow=new Date(t).getUTCDay();
  if(dow===0&&p.last&&p.last.day===new Date(t-864e5).toISOString().slice(0,10))bump(p,'weekend');
  if(HOLIDAYS[day.slice(5)])flag(p,HOLIDAYS[day.slice(5)]);
  if(d===13&&dow===5)flag(p,'d_friday13');
  if(total>=1000&&String(total)===[...String(total)].reverse().join(''))flag(p,'mirror');
  p.last={day,total};
  return unlock(p,day);
}

const have=(p,a)=>Math.min(a.goal,p.s[a.stat]||0);
root.CTC={PROGRESS_KEY,XP,STREAK_STEPS,mult,levelCost,levelStart,levelInfo,LEVEL_TITLES,TIERS,GROUPS,ACH,ACH_BY,create,parse,addCard,addGame,have};
})(globalThis);
