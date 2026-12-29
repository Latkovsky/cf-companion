// Run from the project root with the two local, read-only parser exports.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=path=>fs.readFileSync(path,'utf8');
const files={'world/6':'build/previous-save-6.json','world/7':'build/enriched.json'};
const index=Object.entries(files).map(([path,file])=>{
  const w=JSON.parse(read(file));
  return [+path.slice(6),'slot',w.year,w.day,w.coach,w.mine,0,w.played,0];
}).reverse();
const nodes={'#match-events':{dataset:{}}};
const context=vm.createContext({console,window:{},scrollTo(){},document:{
  querySelector:key=>key==='#search'?null:(nodes[key]??={}),addEventListener(){}
},fetch:async path=>({
  json:async()=>{
    if(path==='index.json')return index;
    if(path==='crests.json')return {};
    if(path==='tournaments.json')return JSON.parse(fs.readFileSync('assets/tournaments.json','utf8'));
    return {world:JSON.parse(read(files[path])),moves:[]};
  },
  text:async()=>{
    if(path==='index.json')return JSON.stringify(index);
    if(path==='crests.json')return '{}';
    if(path==='tournaments.json')return read('assets/tournaments.json');
    return JSON.stringify({world:JSON.parse(read(files[path])),moves:[]});
  }
})});
const run=source=>vm.runInContext(source,context);
async function check(){
  run(read('assets/history.js'));
  await run(read('assets/app.js'));
  assert.equal(nodes['#message'].textContent,undefined);
  assert.equal(run(`tournamentGroups().groups.length`),41);
  assert.equal(run(`tournamentGroups().groups.find(([i])=>i===97)[1].length`),3);
  assert.equal(run(`tournamentGroups().groups.find(([i])=>i===152)[1].length`),4);
  assert.equal(run(`new Set([...tournamentGroups().groups.flatMap(g=>g[1]),...tournamentGroups().international,...tournamentGroups().national]).size`),116);
  const england=run(`tournamentList('англия',[],true)`);
  assert.match(england,/nation-97" aria-expanded="true"/);
  assert.match(england,/Кубок \(Англия\)/);assert.doesNotMatch(england,/Испания/);
  assert.match(run(`tournamentList('лч',[],true)`),/Лига чемпионов УЕФА/);
  assert.equal(run(`podiums().filter(p=>p.y===2026&&p.second!=null).length`),109);
  assert.equal(run(`podiums().filter(p=>p.y===w.year&&w.cups[p.k].league).length`),0);
  assert.equal(run(`w.honours.every(h=>podiums(h[1]).some(p=>p.y===h[0]&&p.first===h[2]&&p.second===h[3]))`),true);
  assert.match(run(`pages.cup('konrent.q:60:0',2027,'champions')`),/1 место[\s\S]*Atlético Madri[\s\S]*2 место[\s\S]*Barcelona/);
  assert.ok(run(`Object.keys(w.cups).filter(k=>!k.startsWith('konrent.n:')).every(k=>['scorers','results','calendar','champions'].every(sec=>competitionNav(k,w.year,'').includes(cupPath(k,w.year)+'/'+sec)))`));
  const changed=run(`(()=>{
    const old=w,oldIndex=index;
    try{
      w={...old,mine:14,career:[[2026,3,61,38,13],[2027,3,58,34,11]],jobs:[['23.01.2028',74,'Barcelona','']],managers:[[old.coach,162,14,-1,3,[],[],true]]};
      index=[current,[current[0]+1,current[1],w.year,w.day,w.coach,8],[0,'unrelated',2026,1,w.coach,4]];
      return coachClubs();
    }finally{w=old;index=oldIndex}
  })()`);
  assert.match(changed,/Сейчас · с 23.01.2028[\s\S]*Barcelona[\s\S]*Предыдущий клуб · 2026–2027[\s\S]*Atlético Madri[\s\S]*119 матч/);
  assert.doesNotMatch(changed,/club\/(8|4)"/);
  assert.doesNotMatch(changed,/<button|data-go=/);
  assert.equal((changed.match(/class="row tenure/g)||[]).length,2);
  assert.match(run('pages.archive()'),/data-scope="slot"/);
  assert.match(run('pages.slot(current[0])'),/data-scope="snapshot"/);
  const home=run('pages.home()');
  assert.match(home,/class="league-boards"/);
  assert.match(home,/data-go="squad"/);
  assert.match(home,/data-go="finances"/);
  assert.match(home,/data-go="moves\/3">Наши трансферы/);
  assert.ok(home.indexOf('class="league-boards"')<home.indexOf('id="scan"'));
  assert.equal(run(`standings(w.cups[leagues[w.mine]].table,w.cups[leagues[w.mine]].order).rows.length`),20);
  assert.match(run(`pages.squad()`),/Álex Baena/);
  const finance=run(`(()=>{const copy=w.clubFinance;try{w.clubFinance=[3,35775163,8103370,7614892];return pages.finances()}finally{w.clubFinance=copy}})()`);
  assert.match(finance,/35\s775\s163/);assert.match(finance,/488\s478/);
  // Every stage inherits its parent logo. Separate tournaments have separate files.
  const checkMarks=()=>{
    const logos=run(`Object.keys(w.cups).map(k=>tournamentBadge(k))`);
    assert.equal(run('Object.keys(w.cups).filter(k=>!k.startsWith("konrent.n:")).length'),116);
    assert.equal(new Set(logos).size,116);
    for(const html of logos){
      const path=html.match(/src="(tournaments\/[a-zA-Z0-9_-]+\.webp)"/)?.[1];
      assert.ok(path&&fs.existsSync('assets/'+path),html);
    }
    assert.ok(run(`Object.entries(w.cups).every(([k,t])=>!t.parent||tournamentBadge(k)===tournamentBadge(t.parent))`));
    assert.match(run('pages.world()'),/tournaments\/russia-russian-premier-league/);
    assert.match(run('pages.club(3)'),/tournaments\/spain-la-liga/);
  };
  checkMarks();
  assert.match(run(`pages.career('trophies')`),/tournaments\/trophy-4.png/);
  assert.equal(run('w.records.length'),2416);
  assert.equal(run('w.honours.length'),109);
  assert.equal(run('w.pastGames.length'),6);
  assert.equal(run('w.mismatch'),0);
  assert.equal(run('moves.length'),3021);
  assert.equal(run('new Set(moves.map(m=>m[0])).size'),3021);
  assert.equal(run('w.records.every(r=>r[3]===3*r[5]+r[4]-r[5]-r[6])'),true);
  const cross=run(`pages.moves('','cross')`);
  assert.match(cross,/Межсезонье · 3021/);
  assert.match(cross,/data-go="snap\/6\/moves\/\/cross"/);
  assert.equal((cross.match(/class="transfer"/g)||[]).length,40);
  assert.equal((run('transferChunk()').match(/class="transfer"/g)||[]).length,40);
  assert.ok(run(`transferSource.some(m=>transferMatches(m,'atletico'))`));
  assert.match(run('pages.moves()'),/За сезон · 0/);
  const price=run('transferFees');
  const a=['Lukas Hradecky',70,37,0],b=['Other',65,33,3],stay=['Keeper',1,30,0];
  const buy=[3414,a[0],528,3,2027,30,false,70,37,0,11],sell=[101,b[0],3,107,2027,30,false,65,33,3,11];
  const start=[10,3,4526368,0,[stay],30],end=[13,3,6900520,0,[stay],37];
  const gone=[3414,a[0],3,2027,30,70,37,11,12,0];
  const estimate=price(2027,[buy],[gone],[start,end]);
  assert.equal(estimate.get(buy).amount,2374152);
  assert.equal(price(2027,[buy],[],[start,end]).size,0); // unmatched roster
  assert.equal(price(2027,[buy],[gone],[end]).size,0); // no baseline
  assert.equal(price(2027,[buy],[gone],[start,[13,3,500,0,[stay],37]]).size,0); // reset
  const pair=price(2027,[buy,sell],[],[[10,3,0,0,[stay,b],30],[11,3,800,600,[stay,a],30]]);
  assert.equal(pair.get(sell).amount,600);
  assert.equal(pair.get(buy).amount,800);
  const second=[101,b[0],107,3,2027,30,false,65,33,3,11];
  assert.equal(price(2027,[buy,second],[],[start,[11,3,8000000,0,[stay,a,b],30]]).size,0);
  context.transfersFixture=[buy,sell,[...buy.slice(0,1),'Old',528,3,2026,59,false,70,36,0,4]];
  context.estimated=estimate;
  run('const oldMoves=moves; moves=transfersFixture; fees=estimated');
  const incoming=run(`pages.moves('3','season-in')`);
  assert.match(incoming,/Lukas Hradecky/);
  assert.match(incoming,/≈ 2\s374\s152/);
  assert.match(incoming,/club\/528[\s\S]*перешёл в[\s\S]*club\/3/);
  assert.doesNotMatch(incoming,/Old|Other/);
  assert.match(run(`pages.moves('3','season-out')`),/Other/);
  run('moves=oldMoves;fees=new Map()');
  const loanEvents=run('loanEvents');
  const player=['Mohamed Simakan',72,27,2];
  const incomingLoan=[875,player[0],41,3,2027,51,false,72,27,2,17];
  const returned=[875,player[0],3,41,2027,51,false,72,27,2,18];
  const changes=[returned,incomingLoan],scans=[[16,2027,[]],[17,2027,[[...player,3,41]]],[18,2027,[]]];
  const direct=loanEvents(changes,scans,[]);
  assert.equal(direct.get(incomingLoan).kind,'loan');
  assert.equal(direct.get(returned).kind,'return');
  assert.ok(!direct.get(returned).estimated);
  const legacy=scans.map(([id,y])=>[id,y,null]);
  const finances=scans.map(([id])=>[id,3,100,200,id===17?[stay,player]:[stay],51]);
  assert.equal(loanEvents(changes,legacy,finances).get(returned).estimated,true);
  assert.equal(loanEvents(changes,legacy,[]).size,0);
  assert.equal(loanEvents(changes,scans.map(([id,y])=>[id,y,[]]),finances).size,0);
  assert.equal(loanEvents(changes,legacy,[finances[0],finances[1],[18,3,100,300,[stay],51]]).size,0);
  assert.equal(loanEvents([incomingLoan],legacy,finances).size,0);
  assert.equal(price(2027,[incomingLoan],[],[finances[0],[17,3,200,200,[stay,player],51]],direct).size,0);
  const nextYear=[1,player[0],3,41,2028,0,true,72,28,2];
  assert.equal(loanEvents([nextYear],[scans[1],[20,2028,[]]],[]).get(nextYear).kind,'return');
  context.loanFixture=changes;context.loanMap=direct;
  run('moves=loanFixture;loanMoves=loanMap');
  const loans=run(`pages.moves('3','season-loans')`);
  assert.match(loans,/Аренды · 2/);assert.match(loans,/Возврат из аренды/);
  assert.doesNotMatch(loans,/Сумма неизвестна/);
  run('moves=oldMoves;loanMoves=new Map()');
  assert.match(run(`pages.career('seasons')`),/data-season="2026-3" aria-expanded="false"/);
  assert.match(run(`pages.career('seasons',null,['2026-3'])`),/data-season="2026-3" aria-expanded="true"/);
  assert.match(run(`pages.career('seasons')`),/class="club-focus"[\s\S]*class="gold">1 место · Победитель/);
  const twoTeams=run(`(()=>{w.career.push([2026,14,1,0,0]);try{return pages.career('seasons',null,['2026-3'])}finally{w.career.pop()}})()`);
  assert.match(twoTeams,/data-season="2026-14" aria-expanded="false"/);
  assert.match(twoTeams,/результаты команды за весь сезон/);
  // Same-season moves must count both clubs, without the national team or duplicate titles.
  const managerStats=run(`(()=>{
    const national=+Object.keys(w.teams).find(id=>w.teams[id].national);
    if(!national)throw Error('Missing national team');
    return managerTotals([[2026,3,61,38,13],[2027,3,8,5,1],[2027,14,11,4,3],[2027,national,8,5,3]],
      [[2026,3,'league'],[2026,3,'league'],[2027,14,'cup'],[2027,national,'world']]);
  })()`);
  assert.deepEqual({...managerStats},{games:80,wins:47,draws:16,losses:17,titles:2});
  assert.match(run(`managerHeader('Тренер','А',null,[],[])`),/Винрейт <b>—/);
  assert.match(run(`pages.career()`),/За все клубы[\s\S]*Ничьи[\s\S]*Винрейт/);
  const manager=run(`pages.career('seasons')`);
  assert.match(manager,/data-go="coachYear\/2026\/3"/);
  assert.match(run(`pages.career('trophies')`),/award-strip/);
  assert.doesNotMatch(run('pages.career()'),/award-strip|data-season=/);
  assert.match(run('pages.career()'),/career\/seasons[\s\S]*career\/trophies/);
  const barca=run('pages.clubYear(2026,14)');
  assert.match(barca,/2 место · Финалист/);
  assert.match(barca,/1 место · Победитель/);
  assert.match(barca,/2 место<\/b> · 70 очк/);
  assert.match(barca,/Трофеи сезона · 1/);
  assert.match(barca,/110:75/);
  assert.match(run('pages.club(14)'),/clubYear\/2026\/14/);
  assert.match(run('pages.managers()'),/Обновите сохранение/);
  run(`w.managers=[['Hansi Flick',3,14,1326,-1,[[2026,14,61,36,14],[2026,1326,7,3,1]],[[2026,14,w.titles.find(t=>t[1]===14)[2]]],false],['Old coach',65,-1,-1,14,[[2025,14,30,10,5]],[],false]];prepareManagers()`);
  assert.match(run('pages.club(14)'),/Hansi Flick/);
  assert.match(run('pages.teamManagers(14)'),/Old coach/);
  assert.match(run('pages.manager(0)'),/Кубок \(Испания\)/);
  assert.match(run('pages.manager(0)'),/Германия/);
  assert.match(run('pages.manager(0)'),/flags\/3\.webp/);
  assert.match(run('pages.clubYear(2026,14)'),/Hansi Flick/);
  assert.equal(run('managersByTeam.get(1326)[0]'),0);
  const inter=run('pages.club(8,2026)');
  assert.match(inter,/<b class="rank">5 место<\/b>/);
  assert.match(inter,/<b class="rank">Вылет в полуфинале<\/b>/);
  assert.match(inter,/<b class="rank">Вылет в 1\/4 финала<\/b>/);
  const barcaPanel=run('pages.club(14)');
  assert.match(barcaPanel,/<b class="rank">2 место · Финалист<\/b>/);
  assert.match(barcaPanel,/<b class="gold">1 место · Победитель<\/b>/);
  assert.equal(run(`w.records.every(r=>/^<b class="(rank|gold)">.+<\\/b>/.test(recordText(r)))`),true);
  assert.match(inter,/5 место/);assert.match(inter,/Вылет в полуфинале/);
  assert.match(inter,/Вылет в 1\/4 финала/);assert.match(inter,/teamManagers\/8/);
  assert.match(run('pages.clubYear(2026,8)'),/Вылет в полуфинале/);
  assert.match(run('pages.club(14,2026)'),/Главный тренер/);
  assert.ok(inter.indexOf('Сезоны')<inter.indexOf('club-focus'));
  assert.match(inter,/data-season="2026" aria-expanded="false"/);
  assert.match(inter,/id="season-2026" inert/);
  assert.match(run('pages.club(8,2026,["2026"])'),/data-season="2026" aria-expanded="true"/);
  assert.match(run('pages.club(8,2026,["2026"])'),/data-season="2027" aria-expanded="false"/);
  assert.match(run('pages.club(14,2026)'),/Тренер · 2026/);
  assert.equal(run(`archivedStaff({teams:w.teams,year:2026},w,7).get(14)[0].path`),'snap/7/manager/0');
  assert.equal(run(`archivedStaff({teams:w.teams,year:2024},w,7).has(14)`),false);
  const clLabels=run(`w.records.filter(r=>r[1]==='konrent.q:60:0').map(r=>placing(r[0],r[1],r[2],r[9]))`);
  assert.equal(clLabels.filter(l=>l==='Вылет в группе').length,16);
  assert.equal(clLabels.filter(l=>l==='Вылет в 1/8 финала').length,8);
  assert.equal(clLabels.filter(l=>l==='Вылет в полуфинале').length,2);
  assert.equal(run(`w.records.filter(r=>!w.cups[r[1]]?.league&&!placing(r[0],r[1],r[2],r[9])).length`),0);
  const yearStats=run('pages.coachYear(2026,3)');
  assert.match(yearStats,/111:59/);
  assert.match(yearStats,/Трофеи сезона · 3/);
  assert.match(yearStats,/76 очк/);
  assert.doesNotMatch(manager+yearStats,/data-go="match\//);
  assert.ok(run(`(()=>{const t=w.titles.find(r=>r[5]);w.titles.push([2025,...t.slice(1)]);const result=pages.career('trophies').includes('×2')&&pages.silverware('coach').includes('2025 ·');w.titles.pop();return result})()`));
  const season=run('pages.season(2026)');
  assert.match(season.replace(/<[^>]+>/g,''),/38 матчей · 24 В · 4 Н · 10 П · 67:37 · 76 очков/);
  assert.match(season,/data-go="cup\/league:65:1\/2026"/);
  assert.match(season,/Матчи клуба · 61/);
  assert.equal(run('w.titles.filter(t=>t[0]===2026&&t[5]).length'),3);
  const league=run('pages.cup("league:65:1",2026)');
  assert.match(league,/Итоговая таблица · 2026/);
  assert.doesNotMatch(league,/2027/);
  const leagueGoals=run('pages.cup("league:65:1",2026,"scorers")');
  assert.match(leagueGoals,/22 гола/);
  const id=leagueGoals.match(/data-go="player\/(\d+)"/)[1];
  const clubProfile=run(`pages.player('${id}')`),awardProfile=run(`pages.player('${id}','awards')`);
  assert.match(clubProfile,/Сезон 2026/);
  for(const [label,value] of [['Матчи',61],['Голы',33],['Ассисты',6],['ЖК',2],['КК',0]])assert.ok(clubProfile.includes(`<strong>${value}</strong><span>${label}</span>`));
  assert.match(clubProfile,/Всего за карьеру/);
  assert.match(clubProfile,/flags\/65\.webp/);
  assert.match(clubProfile,/data-season="2026" aria-expanded="false"/);
  assert.match(awardProfile,/С клубами · 3/);
  assert.match(awardProfile,/Отметки в турнирах · 2/);
  assert.doesNotMatch(awardProfile,/Всего за карьеру/);
  assert.equal(run(`player('${id}')[9].reduce((a,r)=>a+r[2],0)`),Number(clubProfile.match(/Всего за карьеру[\s\S]*?<strong>(\d+)/)[1]));
  const algerian=run(`Object.keys(w.players).find(k=>w.players[k][0]==='Ismaël Bennacer')`);
  await run(`playerSeasonInfo('${algerian}',2026)`);
  const international=run(`pages.player('${algerian}','awards')`);
  assert.match(international,/Со сборной · 1/);
  assert.match(international,/Чемпионат Мира/);
  assert.ok(run(`Object.values(w.players).every(p=>flags[p[4]])`));
  assert.ok(run(`previousRoster.get('${id}')===3&&playerWins(2026,3).length===3`));
  assert.ok(run(`previousRoster.get(Object.keys(w.players).find(k=>w.players[k][0]==='Oblak'))!==3`));
  assert.equal(run('w.cups["konrent.q:60:0"].historyTables[0].groups.length'),8);
  run(`const knockoutGames=seasonGames(2026).filter(g=>g[1]==='konrent.q:60:0');const ko=(games,champ)=>playoffData("konrent.q:60:0",games,champ)?.rounds.map(r=>r.ties)??null;const bracket=ko(knockoutGames,3)`);
  assert.equal(run('bracket.map(r=>r.length).join()'),'8,4,2,1');
  assert.equal(run('bracket.flat().flatMap(t=>t.legs).length'),29);
  assert.equal(run('bracket[3][0].legs[0].slice(2,6).join()'),'14,3,1,2');
  assert.equal(run('bracket.map(r=>r.find(t=>t.teams.includes(3)).total.join(":" )).join()'),'1:3,5:3,2:3,1:2');
  assert.equal(run('bracket[0].find(t=>t.teams.includes(18)).winner'),18);
  assert.equal(run('ko(knockoutGames.slice(0,-1),3).map(r=>r.length).join()'),'8,4,2,0');
  assert.equal(run('ko(knockoutGames,14)'),null);
  // All domestic cups and international knockout competitions, even between editions.
  run(`const competitions=Object.keys(w.cups).filter(playoffFormat);
    const bracketOf=(key,year=2026)=>bracketFor(key,year,seasonGames(year).filter(g=>g[1]===key),w.titles.find(t=>t[0]===year&&t[2]===key)?.[1]);
    const tournamentKey=code=>competitions.find(k=>k.startsWith('konrent.'+code+':'))`);
  assert.equal(run('competitions.length'),58);
  assert.ok(run(`competitions.every(k=>pages.cup(k).includes('Сетка плей-офф'))`));
  assert.ok(run(`competitions.filter(k=>k.startsWith('best.y:')).every(k=>bracketOf(k).rounds.every(r=>r.ties.length===r.size&&r.ties.every(t=>t.legs.length===2)))`));
  assert.ok(run(`Array.from('qmoprtzv').every(c=>bracketOf(tournamentKey(c)).rounds.every(r=>r.ties.length===r.size))`));
  assert.equal(run(`bracketOf(tournamentKey('l')).bronze.teams.join()`),'1326,1336');
  assert.equal(run(`bracketOf(tournamentKey('l')).rounds.at(-1).ties[0].winner`),1344);
  assert.equal(run(`bracketOf(tournamentKey('v')).extra.length`),2);
  assert.match(run(`pages.cup(tournamentKey('l'),2026)`),/Матч за 3-е место/);
  assert.match(run(`pages.cup(tournamentKey('k'))`),/Пары пока неизвестны/);
  assert.doesNotMatch(run(`pages.cup(tournamentKey('k'))`),/data-go="match\//);
  assert.equal(run(`bracketOf(tournamentKey('s')).rounds.map(r=>r.ties.length).join()`),'8,4,2,1');
  assert.equal(run(`bracketOf(tournamentKey('d')).rounds.map(r=>r.ties.length).join()`),'8,4,0,0');
  assert.ok(run(`['s','d'].every(c=>bracketOf(tournamentKey(c)).extra.length===8)`));
  assert.ok(run(`!playoffFormat('league:65:1')&&!playoffFormat('konrent.a:-1:0')&&!playoffFormat('konrent.n:169:-1')`));
  assert.equal(run(`playoffData('best.y:1:0',[[1,'best.y:1:0',3,4,2,0]]).rounds[0].ties[0].winner`),null);
  assert.equal(run(`playoffData('best.y:1:0',[[1,'best.y:1:0',3,4,-1,-1],[2,'best.y:1:0',4,3,-1,-1]]).rounds[0].ties[0].total`),null);
  run(`const europa=tournamentKey('s'),recoveredEL=seasonGames(2026).filter(g=>g[1]===europa&&g.cupResult)`);
  assert.equal(run(`recoveredEL.map(g=>g.slice(2,6).join(':')).sort().join()`),'0:7:0:2,68:19:3:0,7:68:4:0');
  assert.equal(run('recoveredEL.at(-1)[0]'),null);
  assert.match(run(`pages.cup(europa,2026)`),/Manchester City 4 : 0 Olympique Lyonnais/);
  assert.match(run(`pages.match(recoveredEL.at(-1).index)`),/Дата финала неизвестна/);
  assert.equal(run(`(()=>{
    const games=seasonGames(2026).filter(g=>g[1]===europa&&!g.derived);
    const rows=w.records.filter(r=>r[0]===2026&&r[1]===europa).map(r=>r.slice());
    rows.find(r=>r[2]===68)[8]++;
    return recoverCupFinish(europa,games,recoveredEL.slice(0,2),rows,[7,68]).length;
  })()`),0);
  const original=JSON.parse(read(files['world/6']));
  const lines=run('playerCompetitions')(original,run('w'),id);
  assert.ok(lines.some(l=>l.team===3&&l.key==='konrent.q:60:0'&&l.apps===13&&l.goals===7));
  assert.ok(lines.some(l=>l.team===1327&&l.apps===3&&l.goals===0));
  assert.equal(run(`playerWins(2026,previousRoster.get(Object.keys(w.players).find(k=>w.players[k][0]==='Carlos Miguel'))).length`),3);
  const previousId=Object.keys(original.players).find(k=>original.players[k][0]==='Álex Baena');
  original.players[previousId][8].pop();
  assert.equal(run('playerCompetitions')(original,run('w'),id).length,0);
  const knockout=run('pages.cup("konrent.q:60:0",2026)');
  run(`const utd=bracket[0].find(t=>t.teams.includes(18));`);
  assert.equal(run('utd.total.join(":")'),'3:3');
  assert.equal(run('utd.inferredPens'),true);
  assert.match(knockout,/Пенальти · по правилам игры/);
  assert.match(run('pages.match(utd.legs[1].index)'),/победитель серии пенальти — Manchester United/);
  assert.doesNotMatch(run('pages.match(utd.legs[0].index)'),/серии пенальти/);
  // Synthetic shootout: Leipzig at home in the return, United first in the tree.
  run(`const withKicks=knockoutGames.map(g=>g===utd.legs[1]?Object.assign(g.slice(),{9:[3,4]}):g)`);
  assert.match(run('shootout(withKicks.find(g=>g[9]))'),/По пенальти: 3 : 4/);
  assert.match(run('playoffBracket("konrent.q:60:0",2026,withKicks,3)'),/Пенальти · 4:3/);
  assert.equal(run('ko(withKicks.map(g=>g[9]?Object.assign(g.slice(),{9:[4,3]}):g),3)'),null);
  assert.equal(run('ko(knockoutGames.map(g=>g===utd.legs[1]?Object.assign(g.slice(),{4:3,5:2}):g),3)[0].find(t=>t.teams.includes(18)).inferredPens'),false);
  assert.equal(run('penaltyScore({9:[-1,-1]})'),null);
  assert.match(knockout,/Сетка плей-офф/);
  assert.equal((knockout.match(/class="ko-leg"/g)||[]).length,29);
  assert.match(run('pages.match(bracket[3][0].legs[0].index)'),/Barcelona/);
  run('const games26=seasonGames(2026).filter(g=>includesClub(g,3))');
  assert.equal(run('games26.filter(g=>g.derived).length'),1);
  assert.equal(run('games26.find(g=>g.derived).slice(2,6).join()'),'3,460,3,1');
  assert.match(run('pages.match(games26.find(g=>g.derived).index)'),/Счёт вычислен по таблицам/);
  assert.equal(run('seasonGames(2026).filter(g=>g[1]==="league:65:1").length'),380);
  assert.equal(run('games26.filter(g=>g[1]==="best.y:127:0").length'),8);
  context.old=JSON.parse(read(files['world/6']));
  // A missing opponent row must suppress the entire derived round in this league.
  assert.equal(run(`finalRound(old,{...w,records:w.records.filter(r=>r[2]!==460)})
    .some(g=>g[1]==='league:65:1')`),false);
  assert.equal(run('calendarFor(old).recovered'),264);
  await run('load(6)');
  assert.match(run('pages.cup("konrent.q:60:0")'),/Сетка плей-офф/);
  checkMarks();
  assert.equal(run('w.year'),2026);
  assert.match(run('archive()'),/Расхождений: 0/);
  assert.equal(run('seasonGames(2026).filter(g=>includesClub(g,3)).length'),58);
  assert.equal(run('w.games.some(g=>g.derived)'),false);
  // Real Madrid 2027: no archive for that year, 61 club games, 10 in the cup.
  // Keep this fixture independent of the private save and of player numbers.
  const awards=run(`(apps,extra=[],records=[])=>{
    const before=w,key='best.y:133:0',title=[2027,4,key,2,0,false];
    try{
      w={year:2028,teams:{4:{name:'Real Madrid'},3:{name:'Other'},8:{national:true}},
        cups:{league:{},europe:{},[key]:{name:'Кубок (Испания)'}},
        players:{test:['Kylian Mbappé',3,29,4,72,77,0,0,[],[[2027,4,apps],[2027,8,3],...extra]]},
        records:[[2027,'league',4,73,38],[2027,'europe',4,33,13],[2027,key,4,27,10],...records],
        titles:[title,title,[2027,3,'league',1,1,true]],honours:[]};
      return playerAwards('test');
    }finally{w=before}
  }`);
  assert.match(awards(61),/С клубами · 1[\s\S]*Кубок \(Испания\)[\s\S]*2027[\s\S]*Real Madrid · По статистике сезона/);
  assert.match(awards(52),/С клубами · 1/);
  for(const html of [awards(51),awards(0),awards(62),awards(61,[[2027,3,1]]),
    awards(61,[],[[2027,'league',4,73,38]])])assert.match(html,/С клубами · 0/);
  // A promoted academy player keeps no youth reference in CyberFoot.
  // Reconnect it only across observed youth squads with an exact identity.
  const origins=run(`(()=>{
    const teams={3:{name:'Atlético Madri'},714:{name:'Fola Esch'},8:{name:'Сборная',national:true}};
    const players={
      a:['José Antonio',3,20,0,65,44],b:['Esteve López',714,18,3,65,33],
      c:['Одинаковый',3,19,1,65,30],c2:['Одинаковый',3,19,1,65,31],
      w:['Не тот возраст',3,21,0,65,30],n:['В сборной',3,20,0,65,30]
    };
    const obs=[
      [9,2028,10,[['3','В сборной',65,20,0,23]]],
      [10,2027,81,[['3','José Antonio',65,19,0,23],['3','Esteve López',65,17,3,22],['3','Одинаковый',65,18,1,20],['3','Не тот возраст',65,19,0,20],['8','В сборной',65,20,0,20]]],
      [11,2028,81,[['3','Будущий',65,18,0,20]]],
      [12,2028,82,[['3','После снимка',65,19,0,20]]]
    ];
    const world={year:2028,teams,players:{...players,['Будущий']:['Будущий',3,18,0,65,20]}};
    return JSON.stringify([...youthOrigins(obs,world,11)]);
  })()`);
  const found=new Map(JSON.parse(origins));
  assert.deepEqual(found.get('a'),{club:'3',year:2027,scan:10});
  assert.deepEqual(found.get('b'),{club:'3',year:2027,scan:10});
  assert.equal(found.get('n').year,2028); // same-year earlier scan, not the future one
  assert.equal(found.has('c'),false); // duplicate current identity is ambiguous
  assert.equal(found.has('c2'),false);
  assert.equal(found.has('w'),false);
  assert.equal(found.has('Будущий'),false); // observations stop at the selected snapshot
  const ordered=JSON.parse(run(`(()=>{
    const world={year:2028,day:81,teams:{3:{name:'Клуб'}},players:{x:['Ранний',3,20,0,65],y:['Поздний',3,20,0,65]}};
    return JSON.stringify([...youthOrigins([
      [20,2028,5,[['3','Ранний',65,20,0,20]]],
      [21,2028,90,[['3','Поздний',65,20,0,20]]]
    ],world,11,81)]);
  })()`));
  assert.equal(ordered.some(([id])=>id==='x'),true); // earlier day despite a later scan id
  assert.equal(ordered.some(([id])=>id==='y'),false); // later day is in the future
  const originHtml=run(`(()=>{
    const id=Object.keys(w.players).find(k=>w.players[k][0]==='Álex Baena');
    const old=new Map(youthOriginsMap);youthOriginsMap.set(id,{club:+player(id)[1],year:w.year,scan:current[0]});
    const profileHtml=pages.player(id);youthOriginsMap.clear();for(const [k,v] of old)youthOriginsMap.set(k,v);return profileHtml;
  })()`);
  assert.match(originHtml,/Воспитанник академии/);
  assert.match(originHtml,/class="player-origin"/);
  assert.match(originHtml,/Молодёжный состав · сезон 2026/);
  const youthHtml=run(`(()=>{
    const t=w.teams[3],oldu=t.youth;t.youth=[['Тестовый Выпускник',65,18,2,31]];
    const clubHtml=pages.club('3'),squadHtml=pages.squad();t.youth=oldu;return [clubHtml,squadHtml];
  })()`);
  for(const html of youthHtml){assert.match(html,/Академия · 1/);assert.match(html,/Тестовый Выпускник/);assert.match(html,/Центральный защитник · 18 лет/);}
  console.log('OK: 2026 season, 61 fixtures, year-specific routes, groups, player profile, rollover, academy and archive');
}
check().catch(e=>{console.error(e);process.exitCode=1});
