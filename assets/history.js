'use strict';

// Old scans kept the parent competition in games, but a separate stage in tables.
// Recover only a unique window of whole matchdays matching every stored column.
function matchesTable(games,table){
  const rows={};
  for(const [, ,h,a,x,y] of games){
    if(!table[h]||!table[a])return false;
    for(const [id,f,b] of [[h,x,y],[a,y,x]]){
      const r=rows[id]??=[0,0,0,0,0,0];
      r[0]+=f>b?3:f===b?1:0;r[1]++;r[2]+=+(f>b);r[3]+=+(f<b);r[4]+=f;r[5]+=b;
    }
  }
  return Object.entries(table).every(([i,r])=>r.every((v,j)=>v===(rows[i]?.[j]??0)));
}

function findStage(table,calendar){
  const n=Object.values(table).reduce((s,r)=>s+r[1],0)/2;
  if(!Number.isInteger(n)||n<=0)return;
  let hit;
  for(const [cup,games] of Object.entries(calendar)){
    if(!cup.startsWith('konrent.'))continue;
    const done=games.filter(g=>g[4]>=0);
    for(let i=0;i+n<=done.length;i++){
      if(done[i-1]?.[0]===done[i][0]||done[i+n-1][0]===done[i+n]?.[0]||!table[done[i][2]])continue;
      const part=done.slice(i,i+n);
      if(matchesTable(part,table)){
        if(hit)return;
        hit={cup,part};
      }
    }
  }
  return hit;
}

function components(table,games){
  const sets=new Map(Object.keys(table).map(id=>[+id,new Set([+id])]));
  for(const [, ,h,a] of games){
    const left=sets.get(h),right=sets.get(a);
    if(left&&right&&left!==right)for(const id of right){left.add(id);sets.set(id,left)}
  }
  return [...new Set(sets.values())].map(s=>[...s]);
}

function calendarFor(world){
  const calendar={},stages={};
  world.games.forEach((g,i)=>{g.index=i;(calendar[g[1]]??=[]).push(g)});
  let recovered=0;
  for(const [key,c] of Object.entries(world.cups)){
    if(!key.startsWith('konrent.n:')||!c.table)continue;
    let cup=c.parent,part;
    if(cup)part=(calendar[cup]||[]).filter(g=>g[10]===key);
    else {
      const hit=findStage(c.table,calendar);
      if(!hit)continue;
      ({cup,part}=hit);
      recovered+=Object.values(c.table).filter(r=>r.some(Boolean)).length;
    }
    const groups=c.groups?.length?c.groups:components(c.table,part);
    (stages[cup]??=[]).push({key,part,groups,table:c.table,official:!!c.groups?.length});
  }
  return {calendar,stages,recovered};
}

// Cup numbers can be reassigned, even between two scans of the same year.
function cupKey(key,c){
  if(key.startsWith('league:'))return key;
  return key.split(':')[0]+'|'+c.name;
}

function competitionIndex(world){
  const ids=new Map();
  for(const [key,c] of Object.entries(world.cups)){
    const identity=cupKey(key,c);
    ids.set(identity,ids.has(identity)?null:key);
  }
  return ids;
}

// Match each scorer's goals to the games he played. A valid assignment fills
// every score exactly. Vary one player's quota in the selected match to test
// whether his contribution is required, merely possible, or impossible.
function goalRanges(scorers,scores,target){
  const slots=scores.flatMap((n,i)=>Array(n).fill(i));
  const allowed=scorers.map(p=>slots.map((day,j)=>p.days.has(day)?j:-1).filter(j=>j>=0));
  function possible(who,exact){
    const owners=Array(slots.length).fill(-1);
    const choices=[];
    for(let i=0;i<scorers.length;i++){
      for(let j=0;j<scorers[i].count;j++){
        choices.push(i===who?allowed[i].filter(k=>(slots[k]===target)===(j<exact)):allowed[i]);
      }
    }
    if(choices.length!==slots.length)return false;
    function place(goal,seen){
      for(const k of choices[goal]){
        if(seen[k])continue;
        seen[k]=true;
        if(owners[k]<0||place(owners[k],seen)){
          owners[k]=goal;
          return true;
        }
      }
      return false;
    }
    return choices.every((_,i)=>place(i,[]));
  }
  if(!possible(-1,0))return null;
  return scorers.map(({days,count},i)=>{
    if(!days.has(target))return [0,0];
    let min=0,max=Math.min(scores[target],count);
    while(min<max&&!possible(i,min))min++;
    while(max>min&&!possible(i,max))max--;
    return [min,max];
  });
}

// Compare only the same competition and save. A season total is not a match event.
function goalEvidence(before,after,game,identity,uncertain=[]){
  if(!after||before&&before.year!==after.year)return [];
  const key=competitionIndex(after).get(identity);
  const prevKey=before&&competitionIndex(before).get(identity);
  if(!key||before&&!prevKey)return [];
  const fixtures=(world,id)=>world.games.filter(g=>g[1]===id&&g[4]>=0);
  const recent=fixtures(after,key),previous=before?fixtures(before,prevKey):[];
  const signature=g=>[g[0],...g.slice(2,6)].join('/');
  const known=new Set(previous.map(signature)),now=new Set(recent.map(signature));
  if(!now.has(signature(game))||known.has(signature(game))||previous.some(g=>!now.has(signature(g))))return [];
  const added=recent.filter(g=>!known.has(signature(g)));
  const totals=rows=>{
    const result=new Map();
    for(const [id,n] of rows){
      if(result.has(id)||!Number.isInteger(n)||n<0)return null;
      result.set(id,n);
    }
    return result;
  };
  const start=totals(before?before.cups[prevKey].scorers:[]),end=totals(after.cups[key].scorers);
  if(!start||!end)return [];
  function side(teamId,score){
    const team=after.teams[teamId],old=before?.teams[teamId];
    if(!score||!team||team.national)return [];
    const scored=g=>g[2]===teamId?g[4]:g[3]===teamId?g[5]:0;
    const matches=added.filter(g=>scored(g)>0);
    const target=matches.findIndex(g=>signature(g)===signature(game));
    if(target<0||new Set(matches.map(g=>g[0])).size!==matches.length)return [];
    const members=new Set(team.members);
    if(before&&(!old||team.name!==old.name||old.national||old.members.length!==members.size||old.members.some(id=>!members.has(id))))return [];
    let total=0,delta=0;
    const scorers=[];
    for(const id of members){
      const p=after.players[id],q=before?.players[id];
      if(!p||p[1]!==teamId||before&&(!q||[0,1,3,4].some(i=>p[i]!==q[i])))return [];
      const n=end.get(id)||0,diff=n-(start.get(id)||0);
      if(diff<0)return [];
      total+=n;
      if(!diff)continue;
      const season=p[9].filter(h=>h[0]===after.year&&h[2]>0&&!after.teams[h[1]]?.national);
      if(season.some(h=>h[1]!==teamId)||!season.some(h=>h[1]===teamId&&h[3]>=n))return [];
      const playedDays=new Set(p[8].map(([day])=>day));
      if(matches.length>1&&(playedDays.size!==p[8].length||playedDays.size!==p[6]))return [];
      const days=new Set();
      matches.forEach((m,i)=>{if(playedDays.has(m[0]))days.add(i)});
      if(!days.size)return [];
      delta+=diff;
      scorers.push({id,name:p[0],country:p[4],count:diff,team:teamId,days});
    }
    // Reject incomplete scorer lists, own-goal gaps and inconsistent team totals.
    if(delta!==matches.reduce((n,g)=>n+scored(g),0)||total!==recent.reduce((n,g)=>n+scored(g),0))return [];
    const ranges=goalRanges(scorers,matches.map(scored),target);
    if(!ranges)return [];
    const authors=[],candidates=[];
    scorers.forEach(({days,...player},i)=>{
      const [min,max]=ranges[i];
      if(min)authors.push({...player,count:min,minimum:min!==max});
      if(max>min)candidates.push(player.name);
    });
    if(candidates.length)uncertain.push({team:teamId,candidates,games:matches.length});
    return authors;
  }
  return [...side(game[2],game[4]),...side(game[3],game[5])];
}

// Cards and assists are club-season counters. Restrict each increase to
// the player's appearances across ALL competitions between these scans.
function playerEvidence(before,after,game,identity){
  if(!after||before&&before.year!==after.year)return [];
  const key=competitionIndex(after).get(identity);
  if(!key||!after.games.some(g=>g[1]===key&&[0,2,3,4,5].every(i=>g[i]===game[i])))return [];
  function side(team,score){
    const club=after.teams[team],old=before?.teams[team];
    if(!club||club.national||before&&(!old||old.name!==club.name||old.national))return [];
    const calendar=world=>world.games.filter(g=>g[4]>=0&&(g[2]===team||g[3]===team));
    const fixtures=calendar(after),prior=before?calendar(before):[];
    const signature=(g,world)=>JSON.stringify([g[0],cupKey(g[1],world.cups[g[1]]),...g.slice(2,6)]);
    const played=new Set(prior.map(g=>signature(g,before)));
    const dates=new Map(fixtures.map(g=>[g[0],g]));
    if(dates.size!==fixtures.length||prior.some(g=>!dates.has(g[0])||signature(dates.get(g[0]),after)!==signature(g,before)))return [];
    const added=fixtures.filter(g=>!played.has(signature(g,after)));
    if(!added.some(g=>g[0]===game[0]))return [];
    const goalsFor=g=>g[2]===team?g[4]:g[5];
    const rows=[];
    for(const id of club.members){
      const p=after.players[id],q=before?.players[id];
      if(!p||p[1]!==team||before&&(!q||!old.members.includes(id)||[0,1,3,4].some(i=>p[i]!==q[i])))continue;
      const history=person=>person[9].filter(h=>h[0]===after.year&&h[1]===team);
      const records=history(p),prev=q?history(q):[];
      if(records.length!==1||prev.length>1)continue;
      const ratings=new Map(p[8]);
      const appearances=added.filter(g=>ratings.has(g[0]));
      if(!ratings.has(game[0])||ratings.size!==p[8].length||!Number.isFinite(ratings.get(game[0])))continue;
      const [apps,assists,yellow,red]=[2,4,5,6].map(i=>records[0][i]-(prev[0]?.[i]??0));
      if(apps!==appearances.length||[apps,assists,yellow,red].some(n=>!Number.isInteger(n)||n<0))continue;
      const one=apps===1;
      const assisted=score>0&&appearances.filter(g=>goalsFor(g)>0).length===1;
      rows.push({id,team,name:p[0],country:p[4],rating:ratings.get(game[0]),
        assists:assisted?assists:0,yellow:one&&yellow<=2?yellow:0,red:one&&red<=1?red:0});
    }
    if(rows.reduce((n,p)=>n+p.assists,0)>score)for(const p of rows)p.assists=0;
    return rows;
  }
  return [...side(game[2],game[4]),...side(game[3],game[5])];
}

function uniquePeople(world){
  const out=new Map();
  for(const [id,p] of Object.entries(world.players)){
    const key=JSON.stringify([p[0],p[4],world.year-p[2],p[3]]);
    out.set(key,out.has(key)?null:id);
  }
  return out;
}

function rolloverMoves(before,after){
  if(after.year!==before.year+1)return [];
  const old=uniquePeople(before),now=uniquePeople(after),out=[];
  for(const [key,id] of now){
    const prev=old.get(key);
    if(!id||!prev)continue;
    const a=before.players[prev],b=after.players[id];
    if(a[1]===b[1]||!before.teams[a[1]]||!after.teams[b[1]]||before.teams[a[1]].national||after.teams[b[1]].national)continue;
    if(before.teams[a[1]].name!==after.teams[a[1]]?.name||before.teams[b[1]]?.name!==after.teams[b[1]].name)continue;
    // Require continuity in the player's own previous-season club record.
    const history=a[9].find(h=>h[0]===before.year&&h[1]===a[1]&&h[2]>0);
    if(history&&b[9].some(h=>h[0]===before.year&&h[1]===a[1]&&h[2]>=history[2]&&h[3]>=history[3]))
      out.push([+id,b[0],a[1],b[1],after.year,after.day,true,b[4],b[2],b[3]]);
  }
  return out;
}

// Match the last observation in one season to the FIRST scan of the next.
// Comparing to the latest scan would count mid-season retirements twice.
function rolloverExits(before,after,scan){
  if(!before||after.year!==before.year+1||!scan||!before.season||after.season!==before.season+1)return [];
  const names=world=>{
    const counts=new Map();
    for(const p of Object.values(world.players)){
      const key=p[4]+':'+p[0];
      counts.set(key,(counts.get(key)||0)+1);
    }
    return counts;
  };
  const prior=names(before),next=names(after),out=[];
  if(!next.size)return [];
  const ids=uniquePeople(after);
  for(const [key,id] of uniquePeople(before)){
    if(!id||ids.has(key))continue;
    const [n,club,age,pos,nation]=before.players[id];
    if(!n||age<32||!before.teams[club]||before.teams[club].national||before.teams[club].name!==after.teams[club]?.name)continue;
    const person=nation+':'+n;
    // A continuing namesake can be ruled out only if the number of namesakes fell.
    if((next.get(person)||0)>=prior.get(person))continue;
    out.push([+id,n,club,after.year,after.day,nation,age,scan,null,pos]);
  }
  return out;
}
function retirementHistory(world,absent,rollover){
  const people=new Map(),retired=[],unknown=[],coaches=[];
  for(const p of Object.values(world.players)){
    const key=p[4]+':'+p[0];
    if(!people.has(key))people.set(key,[]);
    people.get(key).push(p);
  }
  const key=(name,nation,year)=>JSON.stringify([name,nation,year]);
  const candidates=new Map();
  for(const m of [...absent,...rollover]){
    const [,name,,year,,nation,age,,,position]=m;
    const cross=m[8]===null;
    const same=(people.get(nation+':'+name)||[]).some(p=>p[2]===age+world.year-year+(cross?1:0)&&p[3]===position);
    if(same)continue;
    const k=key(name,nation,year);
    candidates.set(k,candidates.has(k)?null:m);
    if(age>=(cross?32:33))retired.push(m);
    else unknown.push(m);
  }
  const entries=world.formerPlayers||[],seen=new Set(),repeated=new Set();
  for(const [n,c,y] of entries){const k=key(n,c,y);if(seen.has(k))repeated.add(k);seen.add(k)}
  const promoted=new Set();
  for(const [n,c,y,t] of entries){
    const k=key(n,c,y),m=repeated.has(k)?null:candidates.get(k);
    if(m){
      promoted.add(m);
      const i=unknown.indexOf(m);
      if(i!==-1){unknown.splice(i,1);retired.push(m)}
    }
    coaches.push({name:n,nation:c,year:y,team:t,player:m});
  }
  return {retired,unknown,coaches,promoted};
}

// Accept a missing final round only when both the earlier and the completed
// league tables can be reproduced exactly, including both teams' goal totals.
function finalRound(prior,world){
  if(prior.year+1!==world.year)return [];
  const fixtures={},finals={},out=[];
  for(const g of prior.games)if(prior.cups[g[1]]?.league)(fixtures[g[1]]??=[]).push(g);
  for(const r of world.records)if(r[0]===prior.year&&world.cups[r[1]]?.league)(finals[r[1]]??=[]).push(r);
  for(const [key,rows] of Object.entries(finals)){
    const before=prior.cups[key]?.table,games=fixtures[key];
    if(!before||!games||rows.length!==Object.keys(before).length)continue;
    const after=Object.fromEntries(rows.map(r=>[r[2],r.slice(3,9)]));
    if(Object.keys(after).length!==rows.length||Object.keys(before).some(i=>!after[i]||!world.teams[i]||world.teams[i].name!==prior.teams[i]?.name))continue;
    const done=games.filter(g=>g[4]>=0),pending=games.filter(g=>g[4]<0);
    if(!pending.length||!matchesTable(done,before))continue;
    const used=new Set(),derived=[];
    for(const [day,id,h,a] of pending){
      if(h===a||!before[h]||!before[a]||used.has(h)||used.has(a))break;
      used.add(h);used.add(a);
      const x=after[h][4]-before[h][4],y=after[a][4]-before[a][4];
      if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0)break;
      const g=[day,id,h,a,x,y];g.derived=true;derived.push(g);
    }
    if(derived.length===pending.length&&matchesTable(done.concat(derived),after))out.push(...derived);
  }
  return out;
}

const flags=('AF ZA AL DE AD AO AI AG CW SA DZ AR AM AW AU AT AZ BS BH BD BB BE BZ BJ BM BY BO BA BW BR BN BG BF BI BT CV CM KH CA QA KZ TD CL CN CY TL CO CG KP KR CI CR HR CU DK DJ DM EG SV AE EC ER GB SK SI ES EE ET US FJ FI PH FR GA GM GH GE GD GR GT GY GN GW GQ HT NL HN HK HU YE KY CK FO SB VG IN ID GB IR IQ IE GB IS IL IT ME JM JP JO KE XK KW LA LS LV LB LY LR LI LT LU MO MK MG MY MW MV ML MT MA MR MX MM MZ MD MC MN NA NP NI NE NG NO NZ OM GB PS PA PG PK PY PE PL PR PT KG CF CD DO CZ RO RW RU WS SM LC KN ST VC SN SL RS SC SG SY SO LK SZ SD SE CH SR TJ TH PF TW TZ TG TO TT TN TM TR UA UG UY UZ VU VE VN ZM ZW KM FM MH MU NR PW KI SS TV VI MS TC AS NC GI GP GU MQ GF').split(' ');
function countryFlag(id){
  const region={62:'gbsct',97:'gbeng',145:'gbwls'}[id];
  if(region)return '🏴'+Array.from(region,x=>String.fromCodePoint(0xe0000+x.charCodeAt(0))).join('')+String.fromCodePoint(0xe007f);
  return flags[id]?Array.from(flags[id],x=>String.fromCodePoint(127397+x.charCodeAt(0))).join(''):'';
}

// A shootout can decide an aggregate draw even when the return leg was won.
function penaltyScore(g){
  const p=g[9];
  return Array.isArray(p)&&p.length===2&&p.every(n=>Number.isInteger(n)&&n>=0)&&p[0]!==p[1]?p:null;
}

// Formats in CyberFoot 260630. Group and qualifying games must never become
// knockout ties just because the last saved day happened to contain 1 or 2 games.
function playoffFormat(id){
  if(id.startsWith('best.y:'))return {domestic:true,double:true,doubleFinal:true};
  const code=id.match(/^konrent\.([a-z]):/)?.[1];
  if(!code)return null;
  if(code==='v')return {clubWorld:true,size:2};
  if('lfkegih'.includes(code))return {national:true,size:({l:8,f:4,k:8,e:8,g:8,i:4,h:2})[code]};
  if(!'qsmoprtdz'.includes(code))return null;
  return {triples:code==='r',double:true,doubleFinal:'prt'.includes(code),playIn:'sd'.includes(code),
    size:({r:4,t:2})[code]||8,groupSize:({r:8,t:4,p:20})[code]||16};
}

function playoffTie(first,second,legCount,advanced){
  const teams=first.slice(2,4),legs=second?[first,second]:[first];
  if(teams[0]===teams[1]||teams.some(t=>!Number.isInteger(t)||t<0))return null;
  const complete=legs.length===legCount&&legs.every(g=>[g[4],g[5]].every(n=>Number.isInteger(n)&&n>=0));
  const total=complete?[first[4]+(second?second[5]:0),first[5]+(second?second[4]:0)]:null;
  let winner=total&&total[0]!==total[1]?teams[total[0]>total[1]?0:1]:null;
  const last=legs.at(-1),pens=complete&&penaltyScore(last);
  if(pens){
    if(winner!=null)return null;
    winner=last[pens[0]>pens[1]?2:3];
  }
  if(advanced!=null&&(!teams.includes(advanced)||winner!=null&&winner!==advanced))return null;
  const inferredPens=complete&&winner==null&&advanced!=null&&last[9]==null&&
    legs.every(g=>!g.derived)&&(!second||first[5]===second[5]);
  return {teams,legs,total,winner:winner??advanced??null,inferredPens};
}

function playoffData(id,games,champion,runnersUp){
  const format=playoffFormat(id);
  if(!format)return null;
  const byDate=new Map();
  for(const g of games){
    if(g[1]!==id)continue;
    if(!byDate.has(g[0]))byDate.set(g[0],[]);
    byDate.get(g[0]).push(g);
  }
  const days=[...byDate.keys()].sort((a,b)=>(a??Infinity)-(b??Infinity)).map(d=>byDate.get(d));
  const teams=day=>day.flatMap(g=>g.slice(2,4));
  const unique=day=>new Set(teams(day)).size===day.length*2;
  const groupTeams=new Set(),qualifiers=new Set();
  // International groups play three (national teams) or six (clubs) full
  // matchdays with the same participants, after any qualifying rounds.
  if(format.national||format.groupSize){
    const length=format.national?3:6;
    const start=days.findIndex((day,i)=>{
      if(i+length>days.length||format.groupSize&&day.length!==format.groupSize)return false;
      // CONCACAF groups have three teams with a bye each matchday.
      if(format.triples){
        const block=days.slice(i,i+length),counts=new Map();
        for(const d of block){
          if(d.length!==day.length||!unique(d))return false;
          for(const t of teams(d))counts.set(t,(counts.get(t)||0)+1);
        }
        return counts.size===3*day.length&&[...counts.values()].every(n=>n===4);
      }
      const pool=new Set(teams(day));
      return days.slice(i,i+length).every(d=>d.length===day.length&&unique(d)&&teams(d).every(t=>pool.has(t)));
    });
    if(start<0)days.length=0;
    else {
      for(const day of days.slice(0,start))for(const t of teams(day))qualifiers.add(t);
      for(const day of days.slice(start,start+length))for(const t of teams(day))groupTeams.add(t);
      days.splice(0,start+length);
    }
  }
  const first=days[0]?.length;
  const size=format.domestic?(first||4):format.national&&[2,4,8,16].includes(first)?first:format.size;
  if(![1,2,4,8,16,32].includes(size))return null;
  const rounds=[];
  for(let n=size;n>=1;n/=2)rounds.push({size:n,legs:format.double&&(n>1||format.doubleFinal)?2:1,ties:[]});
  const data={rounds,extra:[],bronze:null,unclassified:[],format,groupTeams,qualifiers};
  // The previous season's honours can retain both finalists without the score.
  if(champion!=null&&runnersUp!=null&&champion!==runnersUp)data.finalists=[champion,runnersUp];
  function take(n,legs){
    const day=days[0];
    if(!day||day.length!==n||!unique(day))return null;
    days.shift();
    const back=legs===2&&days[0]?.length===n?days.shift():[];
    if(!unique(back))return null;
    const ties=day.map(g=>{
      const other=back.find(b=>b[2]===g[3]&&b[3]===g[2]);
      return back.length&&!other?null:playoffTie(g,other,legs);
    });
    return ties.every(Boolean)?ties:null;
  }
  if(format.playIn||format.clubWorld){
    data.extra=take(size,format.clubWorld?1:2)||[];
    if(!data.extra.length)return data;
  }
  for(const r of rounds){
    if(!days.length)break;
    if(r.size===1&&(format.national||format.clubWorld)){
      // Separate the medal matches by the semifinal winners or the roll of honour.
      const semis=rounds.at(-2)?.ties||[];
      const last=days.flat();
      if(last.length===2&&unique(last)){
        const winners=semis.map(t=>t.winner).filter(t=>t!=null);
        if(champion!=null)winners.push(champion);
        const final=last.find(g=>winners.length&&winners.every(t=>g[2]===t||g[3]===t));
        if(!final){data.unclassified=last.map(g=>playoffTie(g,null,1)).filter(Boolean);break}
        const bronze=last.find(g=>g!==final);
        if(semis.every(t=>t.teams.some(team=>bronze.slice(2,4).includes(team))))data.bronze=playoffTie(bronze,null,1);
        days.splice(0,days.length,[final]);
      }
    }
    const ties=take(r.size,r.legs);
    if(!ties)break;
    r.ties=ties;
    if(r.size===1&&champion!=null){
      const final=playoffTie(ties[0].legs[0],ties[0].legs[1],r.legs,champion);
      if(!final)return null;
      ties[0]=final;
    }
  }
  // Only draw a connecting line when the next pairing is actually recorded.
  for(let i=rounds.length-2;i>=0;i--){
    const r=rounds[i],parents=rounds[i+1].ties;
    if(!parents.length)continue;
    const ordered=[],seen=new Set();
    for(const t of parents.flatMap(p=>p.teams)){
      const tie=r.ties.find(a=>a.teams.includes(t));
      if(!tie||seen.has(tie))return null;
      const updated=playoffTie(tie.legs[0],tie.legs[1],r.legs,t);
      if(!updated)return null;
      ordered.push(updated);seen.add(tie);
    }
    r.ties=ordered;r.linked=true;
  }
  const entrants=rounds[0].ties.flatMap(t=>t.teams);
  data.extra=data.extra.map(t=>{
    const advanced=t.teams.filter(a=>entrants.includes(a));
    return advanced.length===1?playoffTie(t.legs[0],t.legs[1],format.double?2:1,advanced[0])||t:t;
  });
  return data;
}

// The next season can retain the four clubs' tournament totals and both
// finalists. Only recover a single final and scheduled semifinal returns
// when each missing score is forced by both teams' complete records.
function recoverCupFinish(id,games,scheduled,records,finalists){
  const format=playoffFormat(id);
  if(!format?.double||format.doubleFinal||!finalists||new Set(finalists).size!==2)return [];
  const data=playoffData(id,games,...finalists);
  const semis=data?.rounds.at(-2)?.ties;
  if(semis?.length!==2||data.rounds.at(-1).ties.length)return [];
  const left=new Map(),recovered=[];
  for(const team of semis.flatMap(t=>t.teams)){
    const rows=records.filter(r=>r[1]===id&&r[2]===team);
    if(rows.length!==1)return [];
    const numbers=rows[0].slice(4,9);
    if(numbers.length!==5||!numbers.every(n=>Number.isInteger(n)&&n>=0))return [];
    left.set(team,numbers);
  }
  function subtract([,,home,away,x,y]){
    for(const [team,a,b] of [[home,x,y],[away,y,x]]){
      const r=left.get(team);
      if(r){r[0]--;r[1]-=+(a>b);r[2]-=+(a<b);r[3]-=a;r[4]-=b}
    }
  }
  for(const g of games)subtract(g);
  for(const tie of semis){
    const advanced=tie.teams.filter(t=>finalists.includes(t));
    if(advanced.length!==1)return [];
    const loser=tie.teams.find(t=>t!==advanced[0]);
    const [n,,,gf,ga]=left.get(loser);
    if(tie.legs.length===2){
      if(n!==0||!playoffTie(...tie.legs,2,advanced[0]))return [];
      continue;
    }
    const first=tie.legs[0];
    const back=scheduled.filter(g=>g[1]===id&&g[0]>first[0]&&g[2]===first[3]&&g[3]===first[2]);
    if(n!==1||back.length!==1||gf<0||ga<0)return [];
    const game=[...back[0].slice(0,4),...(first[3]===loser?[gf,ga]:[ga,gf])];
    if(!playoffTie(first,game,2,advanced[0]))return [];
    subtract(game);recovered.push(game);
  }
  const [winner,runner]=finalists;
  const [n,,,gf,ga]=left.get(winner);
  if(n!==1||left.get(runner)[0]!==1||gf<ga||ga<0)return [];
  // No date or home side is implied by the order in the roll of honour.
  const final=[null,id,winner,runner,gf,ga];
  subtract(final);
  if([...left.values()].some(r=>r.some(v=>v!==0)))return [];
  recovered.push(final);
  for(const g of recovered){g.derived=true;g.cupResult=true}
  return playoffData(id,[...games,...recovered],winner,runner)?recovered:[];
}

// Keep just the end-of-season club for each unambiguous identity. Player
// numbers change on rollover and a reserve may have no appearance record.
function seasonRoster(source,world){
  const result=new Map();
  if(!source||source.year>=world.year)return result;
  const previous=uniquePeople(source);
  for(const [key,id] of uniquePeople(world)){
    const old=previous.get(key);
    if(!old||!id)continue;
    const club=source.players[old][1],team=source.teams[club];
    if(!team||team.national||team.name!==world.teams[club]?.name||!team.members.includes(+old))continue;
    const clubs=world.players[id][9].filter(r=>r[0]===source.year&&!world.teams[r[1]]?.national);
    if(clubs.length&&clubs.at(-1)[1]!==club)continue;
    result.set(id,club);
  }
  return result;
}

// A player who played more games than the club played outside a competition
// must have appeared in it. Use only one club spell and complete season totals.
function seasonParticipation(world,history,year){
  if(year>=world.year)return;
  const spells=history.filter(r=>r[0]===year&&!world.teams[r[1]]?.national);
  if(spells.length!==1)return;
  const [,club,apps]=spells[0];
  if(!world.teams[club]||!Number.isInteger(apps)||apps<=0)return;
  const counts=new Map();
  let total=0;
  for(const [y,key,t,,games] of world.records){
    if(y!==year||t!==club)continue;
    if(!world.cups[key]||counts.has(key)||!Number.isInteger(games)||games<0)return;
    counts.set(key,games);
    total+=games;
  }
  if(apps>total)return;
  const competitions=new Set();
  for(const [key,games] of counts){
    if(apps>total-games)competitions.add(key);
  }
  return {club,competitions};
}

// CyberFoot drops the youth-squad entry when a player is promoted. Reconnect
// earlier best.q observations by the same stable identity and record the
// academy only when the match is unique and the age trajectory is exact.
function youthOrigins(observations,world,currentScan,currentDay=world.day){
  const result=new Map(),byName=new Map();
  for(const [scan,year,day,entries] of observations||[]){
    const older=year<world.year;
    const sameYear=year===world.year&&(Number.isInteger(currentDay)&&Number.isInteger(day)
      ?day<currentDay||day===currentDay&&scan<currentScan
      :scan<currentScan);
    if(!older&&!sameYear)continue;
    for(const [club,name,nation,age,pos] of entries||[]){
      const team=world.teams[club];
      if(!team||team.national||!name||!Number.isInteger(age)||age<10||age>25)continue;
      if(!byName.has(name))byName.set(name,[]);
      byName.get(name).push({club,year,scan,nation,age,pos});
    }
  }
  if(!byName.size)return result;
  const identity=p=>[p[0],p[4],p[3],p[2]].join('\u0001');
  const counts=new Map();
  for(const p of Object.values(world.players||{}))counts.set(identity(p),(counts.get(identity(p))||0)+1);
  for(const [id,p] of Object.entries(world.players||{})){
    if(counts.get(identity(p))!==1)continue;
    const candidates=(byName.get(p[0])||[]).filter(o=>o.nation===p[4]&&o.pos===p[3]&&o.age===p[2]-(world.year-o.year));
    if(!candidates.length)continue;
    candidates.sort((a,b)=>b.year-a.year||b.scan-a.scan);
    const best=candidates[0],latest=candidates.filter(o=>o.year===best.year&&o.scan===best.scan);
    if(new Set(latest.map(o=>o.club)).size!==1)continue;
    result.set(id,{club:best.club,year:best.year,scan:best.scan});
  }
  return result;
}

// Assign appearances by day only when the player's entire calendar and the
// competition goal counters reconcile with the team totals in this snapshot.
function playerCompetitions(source,world,id){
  const person=world.players[id];
  if(!person)return [];
  if(source!==world){
    const key=JSON.stringify([person[0],person[4],world.year-person[2],person[3]]);
    if(uniquePeople(world).get(key)!==String(id))return [];
    id=uniquePeople(source).get(key);
  }
  const p=source.players[id];
  if(!p||!p[6]||p[8].length!==p[6])return [];
  const records=p[9].filter(r=>r[0]===source.year&&r[2]>0);
  const teams=new Set(records.map(r=>r[1]));
  if(teams.size!==records.length||records.some(r=>!source.teams[r[1]]||source.teams[r[1]].name!==world.teams[r[1]]?.name))return [];
  const days=new Map(p[8]);
  if(days.size!==p[6])return [];
  const appearances=new Map(),lines=new Map(),target=competitionIndex(world);
  for(const g of source.games){
    if(g[4]<0||!days.has(g[0]))continue;
    const sides=g.slice(2,4).filter(t=>teams.has(t));
    if(!sides.length)continue;
    if(appearances.has(g[0])||sides.length!==1)return [];
    const team=sides[0],key=g[1],cup=source.cups[key];
    if(!cup)return [];
    appearances.set(g[0],team);
    const line=lines.get(key)||{team,key:target.get(cupKey(key,cup)),apps:0,goals:0};
    if(line.team!==team)return [];
    line.apps++;lines.set(key,line);
  }
  if(appearances.size!==days.size)return [];
  for(const [key,cup] of Object.entries(source.cups)){
    const totals=cup.scorers.filter(([i])=>+i===+id);
    if(!totals.length)continue;
    const n=totals[0][1],line=lines.get(key);
    if(!line||totals.length!==1||!Number.isInteger(n)||n<0)return [];
    line.goals=n;
  }
  const rows=[...lines.values()];
  for(const [,t,apps,goals] of records){
    const played=rows.filter(r=>r.team===t);
    if(played.reduce((n,r)=>n+r.apps,0)!==apps||played.reduce((n,r)=>n+r.goals,0)!==goals)return [];
  }
  return rows.filter(r=>r.key).sort((a,b)=>b.apps-a.apps);
}

// Only attribute a change in the managed club's books when the observed
// transfers and disappearances fully explain its roster. The result remains
// an estimate: a purchase and resale between saves can be invisible.
function transferFees(year,changes,missing,finances,loans=new Map()){
  const fees=new Map();
  const identity=(n,c,a,p)=>JSON.stringify([n,c,a,p]);
  const events=[];
  for(const m of changes){
    const [,n,from,to,y,,cross,c,a,p,scan]=m;
    if(!cross&&y===year)events.push({m,scan,from,to,key:identity(n,c,a,p)});
  }
  for(const [,n,from,y,,c,a,,scan,p] of missing){
    if(y===year)events.push({scan,from,key:identity(n,c,a,p)});
  }
  events.sort((a,b)=>a.scan-b.scan);
  let next=0;
  for(let i=1;i<finances.length;i++){
    const prev=finances[i-1],end=finances[i],club=end[1];
    if(prev[1]!==club||prev[0]>=end[0]||prev[2]>end[2]||prev[3]>end[3])continue;
    const squad=new Set(prev[4].map(p=>identity(...p)));
    if(!squad.size||squad.size!==prev[4].length)continue;
    const bought=[],sold=[];
    let valid=true,missingSeller=false;
    while(next<events.length&&events[next].scan<=end[0]){
      const {m,scan,from,to,key}=events[next++];
      if(scan<=prev[0])continue;
      if(from===club){
        if(!squad.delete(key))valid=false;
        if(!m)missingSeller=true;else if(!loans.has(m))sold.push(m);
      }else if(to===club){
        if(squad.has(key))valid=false;
        squad.add(key);if(!loans.has(m))bought.push(m);
      }
    }
    if(!valid||squad.size!==end[4].length||!end[4].every(p=>squad.delete(identity(...p))))continue;
    for(const [side,column] of [[bought,2],[sold,3]]){
      const amount=end[column]-prev[column];
      if(side.length!==1||!Number.isSafeInteger(amount)||amount<=0||amount>2147483647||column===3&&missingSeller)continue;
      fees.set(side[0],{amount,buy:column===2,start:prev[5],end:end[5]});
    }
  }
  return fees;
}

// Return labels by team only when the bracket proves the outcome. Direct
// entrants and play-in winners must both be known before declaring group exits.
function knockoutResults(data,games=[],records=[]){
  const results=new Map();
  if(!data)return results;
  const {groupTeams,qualifiers,rounds,extra,format,bronze}=data;
  const first=rounds[0];
  const entrants=new Set([...extra,...first.ties].flatMap(t=>t.teams));
  for(const t of qualifiers)if(!groupTeams.has(t)&&!entrants.has(t))results.set(t,'Вылет в квалификации');
  if(first.ties.length===first.size&&(!format.playIn||extra.length===first.size)){
    for(const t of groupTeams)if(!entrants.has(t))results.set(t,'Вылет в группе');
  }
  function mark(tie,label){
    const loser=tie.teams.find(t=>t!==tie.winner);
    if(tie.winner!=null&&loser!=null)results.set(loser,label);
  }
  for(const tie of extra)mark(tie,format.clubWorld?'Вылет в предварительном раунде':'Вылет в стыковых матчах');
  for(const r of rounds)for(const tie of r.ties){
    if(r.size===1){
      if(tie.winner!=null){mark(tie,'2 место · Финалист');results.set(tie.winner,'1 место · Победитель')}
    }else mark(tie,r.size===2?'Вылет в полуфинале':`Вылет в 1/${r.size} финала`);
  }
  // The archive may end between the legs of a quarter-final. Derive only
  // the stage, never a score. Require a complete set of consistent totals.
  const quarters=rounds.find(r=>r.size===4);
  if(data.finalists&&quarters?.ties.length===4&&quarters.legs===2&&
     rounds.at(-2).legs===2&&!rounds.at(-2).ties.length&&!format.national){
    const missing=new Map();
    const valid=quarters.ties.every(tie=>{
      const totals=tie.teams.map(team=>{
        const rows=records.filter(r=>r[2]===team);
        if(rows.length!==1)return null;
        const played=games.filter(g=>(g[2]===team||g[3]===team)&&g[4]>=0&&g[5]>=0).length;
        return rows[0][4]-played+tie.legs.filter(g=>g[4]>=0&&g[5]>=0).length;
      });
      const out=totals.indexOf(2),through=1-out;
      if(out<0||tie.winner!=null&&tie.winner!==tie.teams[through])return false;
      const eliminated=tie.teams[out],advanced=tie.teams[through];
      if(data.finalists.includes(eliminated))return false;
      const finalist=data.finalists.includes(advanced);
      if(totals[through]!==4+(finalist?rounds.at(-1).legs:0))return false;
      missing.set(eliminated,'Вылет в 1/4 финала');
      if(!finalist)missing.set(advanced,'Вылет в полуфинале');
      return true;
    });
    if(valid&&missing.size===6)for(const [t,label] of missing)if(!results.has(t))results.set(t,label+' · по числу матчей');
  }
  if(bronze?.winner!=null){mark(bronze,'4 место');results.set(bronze.winner,'3 место')}
  return results;
}

function loanEvents(changes,scans,finances){
  const result=new Map(),byScan=new Map(scans.map((r,i)=>[r[0],i]));
  const money=new Map(finances.map(r=>[r[0],r]));
  const history=new Map();
  for(const m of changes){
    const [,name,from,to,year,,cross,nation,age,pos,scan]=m;
    const index=cross?scans.findIndex(s=>s[1]===year):byScan.get(scan);
    const before=scans[index-1],after=scans[index];
    if(!after)continue;
    const ownerAt=(s,team)=>{
      const rows=s?.[2]?.filter(([n,c,a,p,t])=>n===name&&c===nation&&s[1]-a===year-age&&p===pos&&t===team);
      return rows?.length===1?rows[0][5]:rows?.length?undefined:null;
    };
    if(ownerAt(after,to)===from)result.set(m,{kind:'loan',owner:from});
    else if(ownerAt(before,from)===to&&after[2]!=null&&ownerAt(after,to)===null)result.set(m,{kind:'return',owner:to});
    if(cross)continue;
    const key=JSON.stringify([name,nation,age,pos,year]);
    if(!history.has(key))history.set(key,[]);
    history.get(key).push([index,m]);
  }
  // Legacy imports did not preserve active loans. Only flag a same-day round
  // trip supported by three consecutive, unchanged financial observations.
  for(const events of history.values()){
    events.sort((a,b)=>a[0]-b[0]);
    for(let i=1;i<events.length;i++){
      const [idx,inbound]=events[i-1],[next,outbound]=events[i];
      if(idx<1||next!==idx+1||inbound[5]!==outbound[5]||inbound[2]!==outbound[3]||inbound[3]!==outbound[2])continue;
      if(result.has(inbound)||result.has(outbound)||scans[idx][2]!=null)continue;
      const [a,b,c]=scans.slice(idx-1,next+1).map(s=>money.get(s[0]));
      if(!a||!b||!c||![inbound[2],inbound[3]].includes(a[1])||![b,c].every(r=>r[1]===a[1]&&r[2]===a[2]&&r[3]===a[3]))continue;
      const member=([n,c,age,p])=>n===inbound[1]&&c===inbound[7]&&age===inbound[8]&&p===inbound[9];
      const expected=a[1]===inbound[3]?[0,1,0]:[1,0,1];
      if(![a,b,c].every((r,j)=>r[4].filter(member).length===expected[j]))continue;
      result.set(inbound,{kind:'loan',owner:inbound[2],estimated:true});
      result.set(outbound,{kind:'return',owner:outbound[3],estimated:true});
    }
  }
  return result;
}
