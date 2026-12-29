// Use the local parser exports for the first and third rounds of La Liga 2027.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=path=>fs.readFileSync(path,'utf8');
const worlds=[7,8].map(id=>JSON.parse(read(`build/goal-scan-${id}.json`)));
const scans=worlds.map((w,i)=>[7+i,'slot',w.year,w.day,w.coach,w.mine,0,w.played,0]).reverse();
const nodes={};
const ctx=vm.createContext({console,window:{},scrollTo(){},document:{
  querySelector:k=>k==='#search'?null:(nodes[k]??={}),addEventListener(){}
},fetch:async path=>({
  json:async()=>{
    if(path==='index.json')return scans;
    if(path==='crests.json')return {};
    if(path==='tournaments.json')return JSON.parse(fs.readFileSync('assets/tournaments.json','utf8'));
    return {world:worlds[Number(path.split('/')[1])-7],moves:[]};
  },
  text:async()=>{
    if(path==='index.json')return JSON.stringify(scans);
    if(path==='crests.json')return '{}';
    if(path==='tournaments.json')return read('assets/tournaments.json');
    return JSON.stringify({world:worlds[Number(path.split('/')[1])-7],moves:[]});
  }
})});
const run=s=>vm.runInContext(s,ctx);
async function test(){
  run(read('assets/history.js'));
  await run(read('assets/app.js'));
  assert.equal(nodes['#message'].textContent,undefined);
  // Each goal must have an eligible scorer, with each player's total preserved.
  const ranges=run('goalRanges');
  const scorer=(count,...dates)=>({count,days:new Set(dates)});
  const result=(players,scores)=>JSON.stringify(ranges(players,scores,0));
  assert.equal(result([scorer(1,0),scorer(1,0,1)],[1,1]),'[[1,1],[0,0]]');
  assert.equal(result([scorer(2,0,1),scorer(1,0,1)],[2,1]),'[[1,2],[0,1]]');
  assert.equal(result([scorer(1,1),scorer(1,1)],[1,1]),'null');
  assert.equal(result([scorer(2,0,1),scorer(1,0,1),scorer(1,0,2)],[1,2,1]),'[[0,1],[0,1],[0,0]]');
  const [first]=worlds,third=run('w');
  const club=third.games.filter(g=>g[1]==='league:65:1'&&g.slice(2,4).includes(3));
  const [granada,barcelona,sevilla,next]=club;
  const resolve=async g=>(await run('resolveMatch')(g)).authors,match=run('match'),evidence=run('goalEvidence');
  assert.equal((await resolve(granada)).map(a=>a.name).sort().join(','),'Marcos Llorente,Morten Hjulmand,Thomas Lemar');
  assert.match(match(barcelona.index),/Матч без голов/);
  assert.doesNotMatch(match(next.index),/match-events|Матч без голов/);
  nodes['#match-events']={dataset:{match:String(sevilla.index)}};
  assert.match(match(sevilla.index),/Сверяем статистику/);
  await sevilla.pendingEvents;
  assert.match(nodes['#match-events'].innerHTML,/Pablo Barrios/);
  assert.match(match(sevilla.index),/player\/74/);
  assert.match(match(sevilla.index),/1 гол/);
  assert.equal(sevilla.events.authors.length,1);
  assert.match(match(sevilla.index),/Thomas Lemar/);
  assert.match(match(sevilla.index),/1 передача/);
  assert.doesNotMatch(match(sevilla.index),/Карточки/); // both Sevilla cautions span two matches
  assert.equal(sevilla.events.players.filter(p=>p.team===3).length,11);
  const events=run('playerEvidence');
  const assists=events(null,first,granada,granada[1]).filter(p=>p.assists).map(p=>p.name).sort();
  assert.equal(assists.join(','),'Grimaldo,Pablo Barrios,Álex Baena');
  const goalless=events(first,third,barcelona,barcelona[1]);
  assert.ok(goalless.length>0&&!goalless.some(p=>p.assists));
  const getafe=first.games.find(g=>g[2]===295&&g[3]===164&&g[4]===1);
  const cards=events(null,first,getafe,getafe[1]).filter(p=>p.yellow||p.red);
  assert.equal(cards.length,2);
  assert.ok(cards.some(p=>p.name==='Álex Calatrava'&&p.yellow===2&&p.red===1));
  assert.ok(cards.some(p=>p.name==='De Zárate'&&p.yellow===1&&!p.red));
  const check=(a,b)=>evidence(a,b,sevilla,sevilla[1]).length;
  const options=[];
  assert.equal(evidence(null,third,sevilla,sevilla[1],options).length,0);
  assert.ok(options.some(o=>o.team===3&&o.candidates.includes('Pablo Barrios')));
  const html=run('eventRows')(sevilla,{authors:[],players:[],uncertain:options});
  assert.match(html,/Возможные авторы/);
  assert.doesNotMatch(html,/⚽/);
  assert.equal(check({...first,year:2026},third),0);
  const team=third.teams[3];
  assert.equal(check(first,{...third,teams:{...third.teams,3:{...team,members:team.members.slice(1)}}}),0);
  const cup=third.cups[sevilla[1]];
  assert.equal(check(first,{...third,cups:{...third.cups,[sevilla[1]]:{...cup,scorers:cup.scorers.filter(([i])=>i!==74)}}}),0);
  await run('load(7)');
  assert.equal((await resolve(granada)).length,3);
  assert.equal((await resolve(sevilla)).length,0);
  console.log('OK: Sevilla scorer, Granada scorers, 0:0, upcoming fixture, ambiguous, incomplete and archived results');
}
test().catch(e=>{console.error(e);process.exitCode=1});
