'use strict';
const $=s=>document.querySelector(s),view=$('#view'),msg=$('#message');
let index=[],w,moves=[],exits,badges={},tournamentBadges={},current,route='home',stack=[],busy=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const go=(r,text,cl='')=>`<button class="${cl}" data-go="${esc(r)}">${text}</button>`;
const copyButton='<div class="center"><button class="back" id="copy">Импортировать локальную копию</button></div>';
const update=()=>`<button class="primary" id="scan" ${busy?'disabled':''}>↻　Обновить сохранение</button>`;
const empty=s=>`<div class="empty">${s}</div>`;
const icons=[['home','Главная','M3 10L12 3L21 10V21H15V14H9V21H3Z'],['career','Карьера','M7 3H17V10A5 5 0 0 1 7 10Z M7 5H3Q3 12 7 12 M17 5H21Q21 12 17 12 M12 15V21M7 21H17'],['extras','Другое','M5 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2 M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2 M19 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2'],['clubs','Клубы','M12 2L21 6L19 16L12 22L5 16L3 6ZM8 11L11 14L16 9'],['players','Игроки','M8 7A4 4 0 1 0 16 7A4 4 0 1 0 8 7M4 21Q4 14 12 14Q20 14 20 21']];
let fees=new Map(),loanMoves=new Map();
const tournamentResults=new Map();
let generation=0,stages,recovered,archiveGames,years,peopleByName,seasonScans;
let youthHistory=[],youthOriginsMap=new Map(),peopleSearch=[],teamSearch=[],uiAssetsLoaded=false;
// Cache compressed response text, not parsed worlds. Bound total memory so
// opening many archived seasons cannot accumulate tens of megabytes forever.
const SNAPSHOT_LIMIT=4,SNAPSHOT_CHARS=56e6;
const snapshotCache=new Map();
let snapshotChars=0;
function trimSnapshots(){
  snapshotChars=[...snapshotCache.values()].reduce((n,e)=>n+(e.text?.length||0),0);
  for(const [id,e] of snapshotCache){
    if(snapshotCache.size<=SNAPSHOT_LIMIT&&snapshotChars<=SNAPSHOT_CHARS)break;
    if(e.text==null)continue;
    snapshotCache.delete(id);snapshotChars-=e.text.length;
  }
}
function forgetSnapshots(test=(()=>true)){
  for(const [id,e] of [...snapshotCache])if(test(id)){snapshotCache.delete(id);if(e.text)snapshotChars-=e.text.length}
}
function snapshot(id){
  let entry=snapshotCache.get(id);
  if(entry){snapshotCache.delete(id);snapshotCache.set(id,entry)}
  else{
    const promise=fetch('world/'+id).then(response=>{
      if(response.ok===false)throw new Error('Снимок недоступен');
      return response.text();
    });
    entry={promise,text:null};snapshotCache.set(id,entry);
    promise.then(text=>{
      if(snapshotCache.get(id)!==entry)return;
      entry.text=text;trimSnapshots();
    }).catch(()=>{if(snapshotCache.get(id)===entry)snapshotCache.delete(id)});
  }
  return entry.promise.then(text=>JSON.parse(text));
}
let loading=false;
function locationState(){
  const state={id:current?.[0],route,y:window.scrollY||0};
  if(route==='world'||route==='career/seasons'||route.startsWith('club/')||route.startsWith('player/'))state.ui={openYears:[...view.querySelectorAll('[data-season][aria-expanded="true"]')].map(b=>b.dataset.season)};
  if(route==='home')state.ui={boards:[...view.querySelectorAll('[data-board][aria-expanded="true"]')].map(b=>b.dataset.board)};
  if(route==='world')state.ui={...(state.ui||{}),query:$('#cup-query')?.value||''};
  if(route==='managers'&&$('#manager-query'))state.ui={managerQuery:$('#manager-query').value,limit:managerLimit};
  if(route==='players'||route==='clubs')state.ui={directoryQuery:$('#search')?.value||'',directoryLimit:offset||80};
  if(route.split('/')[0]==='moves')state.ui={query:$('#transfer-search')?.value||'',limit:transferOffset};
  return state;
}
async function loadUiAssets(){
  if(uiAssetsLoaded)return;
  [badges,tournamentBadges]=await Promise.all(['crests.json','tournaments.json'].map(async file=>(await fetch(file)).json()));
  uiAssetsLoaded=true;
}
async function load(id,destination='home',history=[],y=0,restore){
  loading=true;
  const token=++generation;
  try{
    const [list]=await Promise.all([fetch('index.json').then(response=>response.json()),loadUiAssets()]);
    const selected=list.find(a=>a[0]===+id)||list[0];
    if(selected){
      const {world,moves:changes,missing:absent=[],finances=[],loanScans=[],youth:youthRows=[]}=await snapshot(selected[0]);
      const scans=list.filter(a=>a[1]===selected[1]).sort((a,b)=>a[2]-b[2]||a[3]-b[3]||a[7]-b[7]||a[0]-b[0]);
      const last=new Map(scans.map(a=>[a[2],a])),first=scans.find(a=>a[2]===world.year);
      last.set(world.year,selected);
      const previous=last.get(world.year-1);
      let prior,extra=[],departed=[];
      if(previous){
        try{
          prior=(await snapshot(previous[0])).world;
          const oldStages=calendarFor(prior).stages,targets=competitionIndex(world);
          for(const [oldCup,list] of Object.entries(oldStages)){
            const target=targets.get(cupKey(oldCup,prior.cups[oldCup]));
            if(!target)continue;
            world.cups[target].historyTables??=[];
            for(const {table,groups,official} of list){
              if(Object.keys(table).every(i=>world.teams[i]?.name===prior.teams[i]?.name))
                world.cups[target].historyTables.push({year:prior.year,table,groups,official});
            }
          }
          const start=first[0]===selected[0]?world:(await snapshot(first[0])).world;
          extra=rolloverMoves(prior,start);
          departed=rolloverExits(prior,start,previous[0]);
        }catch(e){console.warn('Недоступен снимок для сравнения',e)}
      }
      // Old exports have no manager pool. Only borrow dated season records
      // from the same career, never a later manager's current assignment.
      let staff=new Map();
      const latest=scans.at(-1);
      if(!world.managers?.length&&latest[0]!==selected[0]){
        try{staff=archivedStaff(world,(await snapshot(latest[0])).world,latest[0])}
        catch(e){console.warn('Недоступна история тренеров',e)}
      }
      if(token!==generation)return;
      archiveStaff=staff;
      index=list;current=selected;w=world;youthHistory=youthRows;exits=retirementHistory(world,absent,departed);moves=changes.concat(extra).sort((a,b)=>b[4]-a[4]||b[5]-a[5]);
      loanMoves=loanEvents(moves,loanScans,finances);
      fees=transferFees(world.year,changes,absent,finances,loanMoves);
      seasonScans=last;prepare(prior);
      $('#season').hidden=false;$('#season').textContent='Сезоны · '+w.year;
    }
    if(token!==generation)return;
    if(!selected){
      w=null;index=[];current=null;history=[];destination='home';$('#season').hidden=true;
      moves=[];exits=[];byTeam={};byCup={};seasonScans=new Map();seasonDetails.clear();youthHistory=[];youthOriginsMap=new Map();
    }
    if(!busy){msg.hidden=true;msg.className=''}
    stack=history;route=destination;render(restore);scrollTo(0,y);
  }catch(e){
    if(token!==generation)return;
    msg.hidden=false;msg.textContent='Ошибка открытия архива: '+e.message;
    if(!w)view.innerHTML=update();
  }finally{if(token===generation)loading=false}
}
// Returning from the game must not change an archived slot or local import.
let refreshing=false,pendingLive=false;
window.refreshLive=()=>{
  if(typeof CF==='undefined'||!CF.refresh||loading||busy||refreshing||removing||$('#delete-dialog')?.open||!current||current[8]||current[0]!==index[0]?.[0])return;
  refreshing=true;
  CF.refresh();
};
window.progress=(n,text,running)=>{
  busy=running;msg.hidden=false;msg.className=n===0?'error':'';
  msg.innerHTML=esc(text)+(running?` · ${n}%<progress max="100" value="${n}"></progress>`:'');
  if($('#scan'))$('#scan').disabled=busy;
  if(running)return;
  if(n===100){
    // A repeat import can add a new parser overlay (for example, youth squads)
    // while keeping the same snapshot id. Never serve the previous text.
    forgetSnapshots();
    if(refreshing&&(route!=='home'||loading))pendingLive=true;
    else{pendingLive=false;load()}
  }
  refreshing=false;
  if(n>=99)setTimeout(()=>{if(!busy&&msg.textContent===text)msg.hidden=true},2800);
};
// Both Android Back and the on-screen button use the same history. Keep IDs,
// never decoded worlds: a single roster can contain tens of thousands of players.
function menu(show){
  const panel=$('#more-panel');
  panel.hidden=!show;
  document.body.style.overflow=show?'hidden':'';
  if(show)$('#sheet-grip').focus({preventScroll:true});
  else $('nav [data-go="extras"]')?.focus({preventScroll:true});
}
let dragStart;
document.addEventListener('pointerdown',e=>{
  if(e.target.closest('.more-sheet'))dragStart=e.clientY;
});
document.addEventListener('pointermove',e=>{
  if(dragStart!=null)$('.more-sheet').style.transform=`translateY(${Math.max(0,e.clientY-dragStart)}px)`;
});
function endDrag(e){
  if(dragStart==null)return;
  $('.more-sheet').style.transform='';
  if(e.type==='pointerup'&&e.clientY-dragStart>55)menu(false);
  dragStart=null;
}
document.addEventListener('pointerup',endDrag);
document.addEventListener('pointercancel',endDrag);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#more-panel').hidden)menu(false)});
window.backPage=()=>{
  if($('#delete-dialog')?.open){$('#delete-dialog').close();return true}
  if($('#more-panel').hidden===false){menu(false);return true}
  if(loading||busy||removing)return true;
  const prev=stack[stack.length-1];
  if(!prev&&route==='home')return false;
  if(pendingLive&&(!prev||prev.route==='home')&&(!prev||prev.id===index[0]?.[0])){
    pendingLive=false;load();return true;
  }
  if(prev&&prev.id!==current?.[0]){
    load(prev.id,prev.route,stack.slice(0,-1),prev.y,prev.ui);
    return true;
  }
  if(prev)stack.pop();
  route=prev?.route||'home';render(prev?.ui);scrollTo(0,prev?.y||0);
  return true;
};
document.addEventListener('click',e=>{
  if(e.target.id==='more-panel'||e.target.id==='sheet-grip')return menu(false);
  const b=e.target.closest('button');if(!b||loading||removing)return;
  if(b.id==='search-clear'){
    const input=$('#search');if(!input)return;
    input.value='';input.oninput?.();input.focus();return;
  }
  if(b.hasAttribute('data-delete'))return confirmRemoval(+b.dataset.delete,b.dataset.scope==='slot');
  if(b.hasAttribute('data-board')){
    const key=b.dataset.board,open=b.getAttribute('aria-expanded')!=='true';
    b.closest('section').outerHTML=leagueBoard(leagues[w.mine],key,open);
    const button=$('[data-board="'+key+'"]');
    if(!open&&button.getBoundingClientRect().top<0)button.scrollIntoView({block:'center'});
    button.focus({preventScroll:true});
    return;
  }
  if(b.hasAttribute('data-season')){
    const open=b.getAttribute('aria-expanded')!=='true';
    b.setAttribute('aria-expanded',String(open));
    b.nextElementSibling.toggleAttribute('inert',!open);
    if(open&&b.dataset.person)loadPlayerYear(b);
    return;
  }
  if(b.dataset.go==='extras')return menu(true);
  if(b.closest('.more-sheet'))menu(false);
  if(b.id==='scan'){if(!busy)CF.scan(false);return}
  if(b.id==='copy'){if(!busy)CF.scan(true);return}
  const r=b.dataset.go;if(!r)return;
  if(!busy)msg.hidden=true;
  if(r===route&&r==='career/seasons'){
    if(stack.at(-1)?.route==='career')return window.backPage();
    route='career';render();scrollTo(0,0);return;
  }
  if(r==='back')return window.backPage();
  if(r.startsWith('snap/')){
    const [,id,...dest]=r.split('/');
    return load(id,dest.join('/')||'home',[...stack,locationState()]);
  }
  if(r==='more')return more();
  if(r==='transfer-more'){
    const list=$('#transfer-list');
    if(!list)return;
    list.insertAdjacentHTML('beforeend',transferChunk());
    if(transferOffset>=transferList.length)b.remove();
    return;
  }
  if(r==='home'&&pendingLive){pendingLive=false;return load()}
  if(r==='home')stack=[];
  else if(route!==r&&!(r.startsWith('career/')&&route.startsWith('career/')))stack.push(locationState());
  route=r;render();scrollTo(0,0);
});
function render(restore){const [page,id,tab,section]=route.split('/');$('nav').innerHTML=w?icons.map(([k,t,d])=>go(k,`<svg width="23" height="23" viewBox="0 0 24 24"><path d="${d}"/></svg>${t}`,(k===page||k==='extras'&&['world','managers','manager','cup','champions'].includes(page)||k==='career'&&(page==='coachYear'||page==='silverware'&&id==='coach'))?'on':'')).join(''):'';
if(!w){view.innerHTML=`<section class="hero intro"><div class="eyebrow">CyberFoot · 260630</div><h1>Ваша карьера<br>в цифрах</h1><p>Составы, матчи и турниры из последнего сохранения на телефоне.</p><small>Для чтения закрытой папки понадобится root. Приложение не изменяет файлы игры. Данные остаются на устройстве.</small></section>${update()}${copyButton}`;return}
view.innerHTML=(stack.length?go('back','‹　Назад','back'):'')+pages[page](id,tab,page==='cup'?section:page==='home'?restore?.boards:restore?.openYears);
if(page==='world')setupTournaments(restore);
if(page==='cup'&&section==='scorers'&&+tab<w.year)archiveScorers(id,+tab);
if(page==='moves')setupTransferSearch(restore);
if(page==='player'){
  if(tab==='awards')loadPlayerAwards(id);
  else for(const button of view.querySelectorAll('[data-person][aria-expanded="true"]'))loadPlayerYear(button);
}
if(page==='managers'&&w.managers?.length)setupManagers(restore);
if($('#search')){
  const pageRoute=page,input=$('#search');
  if(restore?.directoryQuery)input.value=restore.directoryQuery;
  input.oninput=()=>search(pageRoute);
  search(pageRoute,restore?.directoryLimit||80);
} }
let leagues,byTeam,byCup,allPeople,allTeams,previousRoster;
const seasonDetails=new Map();
const dateCache=new Map(),stampCache=new Map();
const date=(day,year=w.year)=>{
  const key=day+'/'+year;let text=dateCache.get(key);
  if(text==null){text=new Date(Date.UTC(year,0,day+1)).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});dateCache.set(key,text);if(dateCache.size>1600)dateCache.clear();}
  return text;
};
const stamp=n=>{
  let text=stampCache.get(n);
  if(text==null){text=new Date(n).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});stampCache.set(n,text);if(stampCache.size>300)stampCache.clear();}
  return text;
};
const team=id=>w.teams[id]||{},name=id=>esc(team(id).name||`Команда №${id}`),country=id=>esc(w.countries[id]||''),cup=id=>esc(w.cups[id]?.name||'Турнир'),player=id=>w.players[id];
// National cup IDs vary with the enabled countries. Resolve them by name;
// league keys encode country and tier, international classes identify the event.
function trophy(key,size=40){return tournamentBadge(key,size,true)}
function tournamentBadge(key,size=40,award=false){
  let id=w.cups[key]?.parent||key;
  // Earlier 260630 snapshots saved stage numbers without parent pointers.
  if(id?.startsWith('konrent.n:')){
    const parent={63:'o',64:'p',65:'r',66:'t',157:'g',158:'i',159:'h'}[id.split(':')[1]];
    const options=Object.keys(w.cups).filter(k=>k.startsWith('konrent.')&&!k.startsWith('konrent.n:')&&
      (parent?k.startsWith(`konrent.${parent}:`):w.cups[k].name===w.cups[id]?.name));
    if(options.length===1)id=options[0];
  }
  const competition=w.cups[id];
  if(!competition)return '';
  const code=competition.league?id:id.startsWith('best.y:')?competition.name:id.split(':')[0];
  const logo=tournamentBadges[code];
  if(!logo)return '';
  if(award&&logo.trophy)return `<img class="trophy-photo" style="--size:${size}px" src="tournaments/trophy-${logo.trophy}.png" alt="">`;
  return `<img class="tournament-mark${logo.source==='CF Companion'?' original':''}" style="--size:${size}px" src="tournaments/${esc(logo.id)}.webp" alt="">`;
}
function tournamentHeading(id,year){
  return `<div class="flex tournament-heading">${tournamentBadge(id,58)}<div class="grow"><div class="eyebrow">Сезон ${year}</div><h1>${cup(id)}</h1></div></div>`;
}
function badge(id,size=32){
  const t=team(id),key=t.badge,style=`--size:${size}px`;
  if(t.national&&countryFlag(t.country))return `<span class="badge national-flag" style="${style}">${countryFlag(t.country)}</span>`;
  // CyberFoot keys may contain accents, spaces and apostrophes. Only ASCII filenames pass the WebView allowlist.
  if(Object.prototype.hasOwnProperty.call(badges,key)){
    const file=key.replace(/[^a-zA-Z0-9_-]/g,'_');
    return `<img class="badge" style="${style}" src="crests/${file}.webp" alt="">`;
  }
  return `<span class="badge mono" style="${style};--accent:${/^#[0-9a-f]{6}$/i.test(t.color)?t.color:'#798eb1'}">${esc((t.name||'?').slice(0,2).toUpperCase())}</span>`;
}
function prepare(prior){
  tournamentResults.clear();
  prepareManagers();
  previousRoster=seasonRoster(prior,w);
  youthOriginsMap=youthOrigins(youthHistory,w,current?.[0],current?.[3]??w.day);
  seasonDetails.clear();
  transferList=[];transferSource=[];
  leagues={};byTeam={};allPeople=Object.keys(w.players);
  allTeams=Object.keys(w.teams).sort((a,b)=>team(a).name.localeCompare(team(b).name,'ru'));
  peopleSearch=allPeople.map(i=>{const p=player(i);return [String(i),searchKey(p[0]+' '+team(p[1]).name)]});
  teamSearch=allTeams.map(i=>[String(i),searchKey(team(i).name+' '+w.countries[team(i).country])]);
  const ids=competitionIndex(w);
  for(const [k,c] of Object.entries(w.cups))for(const id of c.order||[])leagues[id]=k;
  ({calendar:byCup,stages,recovered}=calendarFor(w));
  for(const g of w.games)for(const id of [g[2],g[3]])(byTeam[id]??=[]).push(g);
  peopleByName=new Map();
  for(const i of allPeople){
    const n=player(i)[0];
    if(!peopleByName.has(n))peopleByName.set(n,[]);
    peopleByName.get(n).push(i);
  }
  allPeople.sort((a,b)=>player(b)[5]-player(a)[5]);
  w.records??=[];w.honours??=[];
  years=[...new Set([w.year,...w.career.map(h=>h[0]),...w.records.map(h=>h[0]),...w.titles.map(t=>t[0]),...seasonScans.keys()])].sort((a,b)=>b-a);
  const saved=new Map();
  function remember(year,g){
    g.year=year;saved.set([year,...g.slice(0,4)].join('/'),g);
  }
  if(prior)for(const g of prior.games){
    if(!played(g))continue;
    const k=ids.get(cupKey(g[1],prior.cups[g[1]]));
    if(k&&[g[2],g[3]].every(i=>team(i).name===prior.teams[i]?.name)){
      g[1]=k;remember(prior.year,g);
    }
  }
  if(prior)for(const g of finalRound(prior,w))remember(prior.year,g);
  for(const [year,g] of w.pastGames||[])remember(year,g);
  if(prior){
    for(const [year,id,winner,runner] of w.honours||[]){
      const format=playoffFormat(id);
      if(year!==prior.year||!format?.double||format.doubleFinal)continue;
      if(w.titles.some(t=>t[0]===year&&t[2]===id&&t[1]!==winner))continue;
      const games=[...saved.values()].filter(g=>g.year===year&&g[1]===id);
      const scheduled=prior.games.filter(g=>!played(g)&&prior.cups[g[1]]&&ids.get(cupKey(g[1],prior.cups[g[1]]))===id)
        .map(g=>[g[0],id,g[2],g[3]]);
      const results=recoverCupFinish(id,games,scheduled,w.records.filter(r=>r[0]===year),[winner,runner]);
      for(const g of results)remember(year,g);
    }
  }
  archiveGames=[...saved.values()].sort((a,b)=>a.year-b.year||(a[0]??Infinity)-(b[0]??Infinity));
  archiveGames.forEach((g,i)=>g.index='h'+i);
}
const played=g=>g[4]>=0;
function record(id,gs){let r=[0,0,0,0,0,0];for(let g of gs.filter(played)){const [a,b]=g[2]==id?[g[4],g[5]]:[g[5],g[4]];r[0]++;r[a>b?1:a===b?2:3]++;r[4]+=a;r[5]+=b}return r}
const stats=pairs=>`<div class="stats">${pairs.map(([v,k])=>`<div><strong>${v}</strong><small>${k}</small></div>`).join('')}</div>`;
function summary(id,gs){let [n,v,d,l,g,a]=record(id,gs);return stats([[n,'Матчи'],[v,'Победы'],[d,'Ничьи'],[l,'Пораж.'],[g+':'+a,'Голы']])+`<div class="strip"><i style="flex:${v}"></i><i style="flex:${d}"></i><i style="flex:${l}"></i></div>`}
const heading=(t,r,s='Все →')=>`<div class="heading"><h2>${t}</h2>${r?go(r,s,'link'):''}</div>`;
const group=(rows,blank='Нет данных в этом сохранении')=>rows.length?`<section class="group">${rows.join('')}</section>`:empty(blank);
const row=(route,left,title,sub,right='›')=>go(route,`${left}<div class="grow"><b>${title}</b>${sub?`<small>${sub}</small>`:''}</div><span class="right">${right}</span>`,'row');
const clubRow=id=>row('club/'+id,badge(id),name(id),country(team(id).country)+(team(id).national?' · Сборная':''));
const pos=['ВРТ','КЗ','ЦЗ','ПЗ','НАП'];
function portrait(nation,size=38){
  return `<span class="portrait" style="--size:${size}px"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="16" r="10"/><path d="M3 47C3 20 45 20 45 47Z"/></svg><i>${countryFlag(nation)}</i></span>`;
}
function loanOwner(id){
  const owner=w.loans?.[id];
  return owner!=null&&w.teams[owner]&&owner!==player(id)?.[1]?owner:null;
}
function loanNote(id){
  const owner=loanOwner(id);
  return owner==null?'':`<br><span class="loan-mark">Аренда из ${name(owner)}</span>`;
}
function person(id,right){const p=player(id);return p?row('player/'+id,portrait(p[4]),esc(p[0]),`${pos[p[3]]||'—'} · ${name(p[1])} · ${ageText(p[2])}${loanNote(id)}`,right??`<b>${p[5]}</b><small>сила</small>`):''}
function shootout(g){
  const pens=played(g)&&penaltyScore(g);
  return pens?`<small>По пенальти: ${pens.join(' : ')}</small>`:'';
}
function bracketFor(id,year,games,champion){
  const record=w.honours.find(h=>h[0]===year&&h[1]===id);
  const finalists=record?.slice(2,4);
  const valid=finalists?.every(t=>w.teams[t])&&finalists[0]!==finalists[1]&&(champion==null||champion===finalists[0]);
  return playoffData(id,games,champion??(valid?finalists[0]:null),valid?finalists[1]:null);
}
function matchShootout(g){
  if(!played(g)||!playoffFormat(g[1])||g[9]!=null)return shootout(g);
  const year=g.year??w.year;
  const games=seasonGames(year).filter(x=>x[1]===g[1]);
  const champion=w.titles.find(t=>t[0]===year&&t[2]===g[1])?.[1];
  const data=bracketFor(g[1],year,games,champion);
  const tie=data&&[...data.extra,...data.rounds.flatMap(r=>r.ties)].find(t=>t.legs.at(-1)===g);
  if(!tie?.inferredPens)return '';
  const reason=tie.legs.length===2?`По сумме ${tie.total.join(':')}, голов в гостях поровну. `:'';
  return `<small>${reason}По правилам CyberFoot победитель серии пенальти — ${name(tie.winner)}. Счёт серии в архиве отсутствует.</small>`;
}
function matchDate(g){return g[0]==null?`Финал · ${g.year}`:date(g[0],g.year)}
function fixture(g,focus=w.mine){
  let [d,c,h,a,x,y]=g,side=h==focus?1:a==focus?-1:0,diff=side*(x===y&&penaltyScore(g)?g[9][0]-g[9][1]:x-y);
  const cls=!side?'':diff>0?'win':diff<0?'loss':'draw';
  return row('match/'+g.index,`<div>${badge(h,24)}<br>${badge(a,24)}</div>`,`<span>${name(h)}</span><br>${name(a)}`,matchDate(g)+' · '+cup(c)+(g.cupResult?' · Счёт вычислен по статистике':g.derived?' · Счёт вычислен по таблицам':''),played(g)?`<b class="score ${cls}">${x} : ${y}</b>${shootout(g)}`:'—');
}
function showGames(list,focus){return group(list.map(g=>fixture(g,focus)),'Матчей пока нет')}
function pair(g){return `<div class="pair">${[g[2],g[3]].map(id=>go(clubPath(id,g.year),badge(id,50)+name(id))).join(`<strong>${played(g)?g[4]+' : '+g[5]:'VS'}</strong>`)}</div>`}
function standings(t,order=[]){
  const rank=new Map(order.map((i,j)=>[+i,j+1]));
  const rows=Object.entries(t||{}).map(([i,r])=>({i:+i,p:r[0],n:r[1],v:r[2],l:r[3],gf:r[4],ga:r[5]}))
    .sort((a,b)=>(rank.get(a.i)??Infinity)-(rank.get(b.i)??Infinity)||b.p-a.p||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf||team(a.i).name.localeCompare(team(b.i).name));
  return {rank,rows};
}
function tableRows(t,showRank=true,order=[],year=w.year){
  const {rank,rows}=standings(t,order);
  if(!rows.length)return '';
  return `<div class="group"><div class="line top">${showRank?'<span>№</span>':''}<span class="grow">Команда</span><span>И</span><span>В</span><span>Н</span><span>П</span><span class="gd">РМ</span><span>О</span></div>${rows.map(({i,p,n,v,l,gf,ga},j)=>{let d=n-v-l,gd=gf-ga;return go(clubPath(i,year),`${showRank?`<span>${rank.get(i)??j+1}</span>`:''}${badge(i,19)}<span class="grow">${name(i)}</span><span>${n}</span><span>${v}</span><span>${d}</span><span>${l}</span><span class="gd">${gd>0?'+':''}${gd}</span><span><b>${p}</b></span>`,i===w.mine?'line mine':'line')}).join('')}</div>`;
}
function table(id){
  const c=w.cups[id],tableData=c.table||{},seasonStages=stages[id]||[];
  let html='';
  if(Object.keys(tableData).length){
    const stage=seasonStages.find(s=>s.table===tableData||JSON.stringify(s.table)===JSON.stringify(tableData));
    if(!stage)html+=`<h2>Таблица · данные сохранения</h2>${tableRows(tableData,true,c.order)}`;
    else html+=renderStage(stage);
  }
  for(const stage of seasonStages)if(stage.table!==tableData&&JSON.stringify(stage.table)!==JSON.stringify(tableData))html+=renderStage(stage);
  return html;
}
function renderStage(stage,year=w.year){
  let html=stage.official?`<h2>Группы · данные сохранения</h2>`:'<h2>Таблица · проверка календаря</h2>';
  html+=stage.groups.map((group,i)=>{
    const subset={};for(const teamId of group)if(stage.table[teamId])subset[teamId]=stage.table[teamId];
    return `<h3 class="subhead">Группа ${stage.official?String.fromCharCode(65+i):i+1}</h3>${tableRows(subset,false,[],year)}`;
  }).join('');
  if(!stage.official)html+='<small>Этап восстановлен по точному совпадению матчей с итоговыми записями игры.</small>';
  return html;
}
// Fetch the two snapshots bracketing a match, within this save and season.
// Cache the small result on the fixture, never the expanded snapshots.
async function resolveMatch(g){
  const world=w,selected=current,year=g.year??world.year;
  const identity=cupKey(g[1],world.cups[g[1]]);
  const scans=index.filter(r=>r[1]===selected[1]&&r[2]===year)
    .sort((a,b)=>a[3]-b[3]||a[7]-b[7]||a[0]-b[0]);
  if(year===world.year)scans.splice(scans.findIndex(r=>r[0]===selected[0])+1);
  const read=async r=>r[0]===selected[0]?world:(await snapshot(r[0])).world;
  const empty={authors:[],players:[]};
  let end=scans.findIndex(r=>r[3]>=g[0]);
  if(end<0)return empty;
  let after=await read(scans[end]),before;
  // A scan on matchday may have been made before the match was played.
  while(scans[end][3]===g[0]){
    const key=competitionIndex(after).get(identity);
    if(after.games.some(m=>m[1]===key&&m[0]===g[0]&&m[2]===g[2]&&m[3]===g[3]&&played(m)))break;
    if(++end>=scans.length)return empty;
    before=after;after=await read(scans[end]);
  }
  if(after.year!==year||![g[2],g[3]].every(i=>after.teams[i]?.name===world.teams[i]?.name))return empty;
  if(end&&!before)before=await read(scans[end-1]);
  const uncertain=[];
  return {authors:goalEvidence(before,after,g,identity,uncertain),uncertain,players:playerEvidence(before,after,g,identity)};
}
function eventPlayer(g,a,right){
  const same=(g.year??w.year)===w.year&&player(a.id)?.[0]===a.name&&player(a.id)[4]===a.country;
  if(same)return row('player/'+a.id,portrait(a.country),esc(a.name),name(a.team),right);
  return `<div class="row">${portrait(a.country)}<div class="grow"><b>${esc(a.name)}</b><small>${name(a.team)}</small></div>${right}</div>`;
}
function eventRows(g,{authors,players,uncertain=[]}){
  const rows=[];
  for(const [id,n] of [[g[2],g[4]],[g[3],g[5]]]){
    if(!n)continue;
    const side=authors.filter(a=>a.team===id);
    for(const a of side)rows.push(eventPlayer(g,a,`<b class="green">⚽ ${a.minimum?'≥ ':''}${goals(a.count)}</b>`));
    const remaining=n-side.reduce((sum,p)=>sum+p.count,0);
    if(!remaining)continue;
    const info=uncertain.find(x=>x.team===id);
    if(info){
      rows.push(`<details class="goal-options"><summary>${badge(id)}<span class="grow"><b>${name(id)}</b><small>Возможные авторы · ${info.candidates.length}</small></span><b>${goals(remaining)}</b></summary>`+
        `<p>${info.candidates.map(esc).join(' · ')}</p>`+
        `<small>За этот период команда забивала в ${info.games} матчах турнира. Все в списке сыграли в этой встрече и забивали в турнире за период. Точных авторов этих голов в снимках нет.</small></details>`);
    }else rows.push(`<div class="row">${badge(id)}<div class="grow"><b>${name(id)}</b><small>Недостаточно данных об авторах</small></div><b>${goals(remaining)}</b></div>`);
  }
  const passes=players.filter(p=>p.assists),cards=players.filter(p=>p.yellow||p.red);
  let html=rows.length?heading('Голы')+group(rows):'';
  if(passes.length)html+=heading('Голевые передачи')+group(passes.map(p=>eventPlayer(g,p,`<b class="green">${assists(p.assists)}</b>`)));
  if(cards.length)html+=heading('Карточки')+group(cards.map(p=>eventPlayer(g,p,[p.yellow?`🟨 ${p.yellow}`:'',p.red?`🟥 ${p.red}`:''].filter(Boolean).join(' · '))));
  if(authors.length||passes.length||cards.length)html+='<small>Подтверждённые события определены по снимкам, без минут.</small>';
  if(players.length){
    html+=`<details class="ratings"><summary>Оценки игроков · ${players.length}</summary>`;
    for(const id of [g[2],g[3]]){
      const side=players.filter(p=>p.team===id).sort((a,b)=>b.rating-a.rating);
      if(side.length)html+=heading(name(id))+group(side.map(p=>eventPlayer(g,p,p.rating>0?p.rating.toFixed(1):'—')));
    }
    html+='</details>';
  }
  return html;
}
function matchEvents(g){
  if(!played(g)||g.derived)return '';
  const label=g[4]||g[5]?'':'<div class="card center muted">Матч без голов</div>';
  if(g.events)return label+eventRows(g,g.events);
  const source=w;
  g.pendingEvents??=resolveMatch(g).catch(e=>{console.warn('Не удалось сверить статистику',e);return {authors:[],players:[]}});
  g.pendingEvents.then(events=>{
    g.events=events;
    const box=$('#match-events');
    if(w===source&&box?.dataset.match===String(g.index))box.innerHTML=eventRows(g,events);
  });
  return label+`<div id="match-events" data-match="${g.index}"><small>Сверяем статистику…</small></div>`;
}
function match(id){
  const old=String(id).startsWith('h'),g=old?archiveGames.find(x=>String(x.index)===id):w.games[+id];
  if(!g)return empty('Матч отсутствует в этом снимке');
  let h='';
  if(played(g))for(let [i,k] of [[6,'Владение, %'],[7,'Удары'],[8,'В створ'],[11,'Мимо ворот'],[12,'Отборы'],[13,'Ошибки в передачах']]){if(!Array.isArray(g[i])||g[i].length!==2||g[i].some(n=>!Number.isInteger(n)||n<0)||i===6&&g[i][0]+g[i][1]!==100)continue;let [a,b]=g[i];h+=`<div class="stat"><div class="flex"><b>${a}</b><span class="grow center muted">${k}</span><b>${b}</b></div><div class="strip"><i style="flex:${a}"></i><i style="flex:${b}"></i></div></div>`}
  return `<section class="hero center">${go(cupPath(g[1],g.year),tournamentBadge(g[1],28)+cup(g[1]),'link match-cup')}<small>${matchDate(g)} · ${played(g)?'Завершён':'В календаре'}</small>${pair(g)}${matchShootout(g)}</section>`+matchEvents(g)+(g.cupResult?`<p class="muted">Счёт вычислен по итоговой статистике четырёх полуфиналистов и сохранённым матчам турнира. ${g[0]==null?'Дата финала неизвестна. ':''}Подробностей матча в архиве нет.</p>`:g.derived?'<p class="muted">Счёт вычислен по таблицам обеих команд до и после тура. Дата и соперники взяты из календаря. Подробностей матча в архиве нет.</p>':'')+(h?`<div class="card">${h}</div>`:'');
}
function leagueScorers(c){
  return c.scorers.filter(([i,n])=>player(i)&&n>0).sort((a,b)=>b[1]-a[1]);
}
function scorers(key){
  const c=w.cups[key];
  if(!c)return empty('Лига недоступна в этом снимке.');
  return tournamentHeading(key,w.year)+heading('Бомбардиры')+group(leagueScorers(c).map(([id,n])=>person(id,`<b class="green">${n}</b><small>голы</small>`)),'В лиге ещё не забивали.');
}
function leagueBoard(key,kind,open){
  const c=w.cups[key],teams=kind==='teams';
  const {rank,rows}=teams?standings(c.table,c.order):{rows:leagueScorers(c)};
  const title=teams?'Таблица':'Бомбардиры';
  const items=(open?rows:rows.slice(0,5)).map((item,j)=>{
    if(teams){
      const {i,p,n}=item;
      return go('club/'+i,`<span>${rank.get(i)??j+1}</span>${badge(i,19)}<b>${name(i)}</b><span>${n}</span><strong>${p}</strong>`,i===w.mine?'board-row mine':'board-row');
    }
    const [i,n]=item,p=player(i),t=p[1];
    return go('player/'+i,`<span>${j+1}</span>${w.teams[t]?badge(t,19):portrait(p[4],19)}<b>${esc(p[0])}</b><strong>${n}</strong>`,t===w.mine?'board-row mine':'board-row');
  });
  const toggle=rows.length>5?`<button class="board-toggle" data-board="${kind}" aria-expanded="${open}" aria-controls="list-${kind}">${open?'Свернуть':`Все · ${rows.length}`}<span class="season-chevron" aria-hidden="true"></span></button>`:'';
  return `<section class="${teams?'teams':'goals'}-board">${go((teams?'cup/':'scorers/')+key,title+' <span>›</span>','board-title')}
    <div class="board-row board-label"><span>№</span>${teams?'<b>Клуб</b><span>И</span><strong>О</strong>':'<b>Игрок</b><strong>Г</strong>'}</div>
    <div id="list-${kind}">${items.join('')||empty(teams?'Нет данных.':'Пока нет голов.')}</div>${toggle}</section>`;
}
function leagueDashboard(key,boards=[]){
  const c=w.cups[key];
  if(!c)return empty('Нет таблицы лиги для этой команды.');
  return heading(cup(key),'cup/'+key,'Турнир →')+`<div class="league-boards">${['teams','goals'].map(k=>leagueBoard(key,k,boards.includes(k))).join('')}</div>`;
}
const roleNames=['Вратарь','Крайний защитник','Центральный защитник','Полузащитник','Нападающий'];
function squadRow(i,lent){
  const [n,t,age,role,nation,power]=player(i);
  const code=pos[role]||'—',label=roleNames[role]||'Позиция неизвестна';
  const sub=label+' · '+ageText(age).replace(' ',' ')+(lent?' · '+name(t):loanNote(i));
  return go('player/'+i,`${portrait(nation,32)}<div class="grow"><b>${esc(n)}</b><small>${sub}</small></div>
    <span class="role-code" aria-label="${label}">${code}</span><span class="squad-power"><strong>${esc(power??'—')}</strong><small>сила</small></span>`,
    'row squad-row role-'+(roleNames[role]?role:'other'));
}
function roster(players,lent=false){
  const sorted=players.filter(i=>player(i)).sort((a,b)=>player(a)[3]-player(b)[3]);
  return group(sorted.map(i=>squadRow(i,lent)));
}
function youthRow([n,nation,age,role,power]){
  const code=pos[role]||'—',label=roleNames[role]||'Позиция неизвестна';
  return `<div class="row squad-row youth-row role-${roleNames[role]?role:'other'}">${portrait(nation,32)}<div class="grow"><b>${esc(n)}</b><small>${label} · ${ageText(age)}</small></div>
    <span class="role-code" aria-label="${label}">${code}</span><span class="squad-power"><strong>${esc(power??'—')}</strong><small>сила</small></span></div>`;
}
function youthSection(id){
  const list=team(id).youth||[];
  return list.length?heading('Академия · '+list.length)+group(list.map(youthRow)):'';
}
function academyGraduates(id){
  const ids=[...youthOriginsMap].filter(([pid,o])=>o.club===String(id)&&player(pid))
    .sort((a,b)=>b[1].year-a[1].year||player(a[0])[0].localeCompare(player(b[0])[0],'ru')).map(([pid])=>pid);
  return ids.length?heading('Воспитанники · '+ids.length)+group(ids.map(pid=>{
    const p=player(pid),o=youthOriginsMap.get(pid);
    return row('player/'+pid,portrait(p[4]),esc(p[0]),`${pos[p[3]]||'—'} · ${name(p[1])} · ${ageText(p[2])}<br><span class="origin-mark">Выпуск академии · ${o.year}</span>`);
  })):'';
}
function academySection(id){return academyGraduates(id)+youthSection(id)}
function squad(){
  const id=w.mine,t=team(id);
  if(!t.members)return empty('Нет состава в этом снимке.');
  const lent=Object.keys(w.loans||{}).filter(i=>loanOwner(i)===id&&player(i));
  const players=t.members.filter(i=>player(i));
  return '<h1>Состав</h1>'+group([clubRow(id)])+heading('Игроки · '+players.length)+roster(players)+
    youthSection(id)+(lent.length?heading('Отданы в аренду · '+lent.length)+roster(lent,true):'');
}
function finances(){
  const id=w.mine,full=w.clubFinance,totals=w.transferTotals;
  const valid=a=>a&&a[0]===id&&a.every(Number.isSafeInteger);
  const money=n=>n.toLocaleString('ru-RU');
  const line=(title,n,highlight=false)=>`<div class="account-line"><span>${title}</span><b class="${highlight?(n<0?'negative':'green'):''}">${money(n)}</b></div>`;
  let html='<h1>Финансы</h1>'+group([clubRow(id)])+`<small>${date(w.day,w.year)}</small>`;
  if(valid(full)){
    const [,cash,income,cost]=full;
    html+=`<section class="hero"><div class="eyebrow">Баланс клуба</div><h1>${money(cash)}</h1></section>`+
      heading('За сезон · '+w.year)+group([line('Доходы',income),line('Расходы',cost),line('Итог сезона',income-cost,true)]);
  }else html+=empty('В снимке нет полного отчёта. Обновите сохранение на главной, чтобы прочитать финансы из игры.');
  if(valid(totals)){
    const [,spent,sold]=totals;
    html+=heading('Трансферы','moves/'+id,'Сделки →')+group([line('Покупки',spent),line('Продажи',sold),line('Сальдо',sold-spent,true)]);
  }
  return html;
}
function home(idParam,tab,boards){
  const id=w.mine,gs=byTeam[id]||[],next=gs.find(g=>!played(g)),league=leagues[id],rank=w.cups[league]?.order?.indexOf(id)+1;
  const shortcuts=w.teams[id]?`<div class="club-actions">${go('squad','Состав')}${go('finances','Финансы')}${go('moves/'+id,'Наши трансферы')}</div>`:'';
  return `<section class="hero club-head">${profileFlag(team(id).country)}<div class="flex">${badge(id,66)}<div class="grow"><div class="eyebrow">Сезон ${w.year} · ${esc(w.coach)}</div>${go('club/'+id,`<h1>${name(id)}</h1>`)}${league?go('cup/'+league,`<small><b class="rank">${rank} место</b> · ${cup(league)}</small>`):''}</div></div>${summary(id,gs)}</section>`+
    shortcuts+`<small class="center">${date(w.day,w.year)} · ${go('seasons','История сезонов','link')}</small>`+
    (next?heading('Следующий матч','games/'+id+'/next','Календарь →')+`<section class="card center">${go('match/'+next.index,date(next[0])+' · '+cup(next[1]),'link')}${pair(next)}</section>`:'')+
    leagueDashboard(league,boards)+heading('Игровой мир','world')+
    group([row('world','',`${w.played} из ${w.games.length} матчей`,`${goals(w.goals)} · ${allPeople.length.toLocaleString('ru-RU')} игроков`),row('moves','','Трансферы',moveSummary(moves))])+
    `<small class="center">${current[8]?'Локальная копия':'Из игры'} · ${stamp(current[6])} · ${go('archive','История снимков','link')}</small>${update()}`;
}
function tabs(arr,active,className=''){return `<div class="tabs${className?' '+className:''}">${arr.map(([path,s])=>go(path,s,path===active?'on':'')).join('')}</div>`}
function games(id,tab='done'){const gs=id.startsWith('c:')?byCup[id.slice(2)]||[]:byTeam[id]||[],base='games/'+id+'/';return `<h1>${id.startsWith('c:')?cup(id.slice(2)):name(id)}</h1>`+tabs([[base+'done','Результаты'],[base+'next','Календарь']],base+tab,'page-tabs')+showGames(tab==='done'?gs.filter(played).reverse():gs.filter(g=>!played(g)))}
function tournamentGroups(){
  const countries=new Map(),international=[],national=[];
  const ids=new Map(Object.entries(w.countries).map(([i,n])=>[n,+i]));
  for(const [k,c] of Object.entries(w.cups)){
    if(k.startsWith('konrent.n:')||c.parent)continue;
    const domestic=k.startsWith('best.y:');
    // Legacy snapshots only have the country in the national cup's name.
    const countryId=c.league?+k.split(':')[1]:domestic?(c.country??ids.get(c.name.match(/^Кубок \((.+)\)$/)?.[1])):null;
    if(countryId!=null&&w.countries[countryId]){
      if(!countries.has(countryId))countries.set(countryId,[]);
      countries.get(countryId).push(k);
    }else (playoffFormat(k)?.national?national:international).push(k);
  }
  const level=k=>w.cups[k].league?+k.split(':')[2]:Infinity;
  const groups=[...countries].sort(([a],[b])=>w.countries[a].localeCompare(w.countries[b],'ru'));
  for(const [,list] of groups)list.sort((a,b)=>level(a)-level(b));
  return {groups,international,national};
}
function tournamentRow(k){
  const list=byCup[k]||[],c=w.cups[k];
  const level=c.league?'Дивизион '+k.split(':')[2]+' · ':'';
  const count=list.length?`${list.filter(played).length} из ${list.length} матчей`:'Нет встреч в календаре';
  return row('cup/'+k,tournamentBadge(k),cup(k),level+count);
}
function tournamentList(query='',expanded=[],autoOpen=false){
  const {groups,international,national}=tournamentGroups();
  const normalize=v=>normalizeTransfer(v).replace(/ё/g,'е').replace(/[^а-яa-z0-9]+/g,' ').trim();
  const terms=normalize(query).split(' ').filter(Boolean);
  const matches=text=>terms.every(t=>normalize(text).includes(t));
  const aliases={'konrent.q':'ЛЧ Champions League','konrent.s':'ЛЕ Europa League','konrent.d':'ЛК Лига конференций','konrent.l':'ЧМ Чемпионат мира','konrent.k':'Евро','league:97:1':'АПЛ Premier League'};
  const hit=(k,n='')=>matches([n,w.cups[k].name,aliases[k]||aliases[k.split(':')[0]]||'',w.cups[k].league?'дивизион '+k.split(':')[2]:''].join(' '));
  const block=(title,items)=>items.length?heading(title)+group(items):'';
  const items=[];
  for(const [i,list] of groups){
    const visible=list.filter(k=>hit(k,w.countries[i]));
    if(!visible.length)continue;
    const key='nation-'+i,open=expanded.includes(key)||autoOpen&&terms.length>0;
    items.push(`<div class="club-season"><button class="row season-button nation-row" data-season="${key}" aria-expanded="${open}" aria-controls="${key}">
      <img src="flags/${i}.webp" alt=""><b class="grow">${country(i)}</b><small>${visible.length}</small><span class="season-chevron" aria-hidden="true"></span></button>
      <div class="season-panel" id="${key}"${open?'':' inert'}><div><section class="club-focus">${visible.map(tournamentRow).join('')}</section></div></div></div>`);
  }
  return block('Международные турниры',international.filter(k=>hit(k)).map(tournamentRow))+
    block('Сборные',national.filter(k=>hit(k)).map(tournamentRow))+block('Страны',items)||empty('По запросу ничего не найдено.');
}
function tournament(){
  return `<div class="eyebrow">Сезон ${w.year}</div><h1>Турниры</h1>`+
    `<div class="catalog-links">${go('champions','Чемпионы')}${go('seasons','Итоги сезонов')}</div>`+
    '<input type="search" id="cup-query" placeholder="Страна, лига или кубок" aria-label="Поиск турниров">'+
    `<div id="cup-list">${tournamentList()}</div>`;
}
function setupTournaments(restore){
  const input=$('#cup-query');
  input.value=restore?.query||'';
  if(restore)$('#cup-list').innerHTML=tournamentList(input.value,restore.openYears);
  input.oninput=()=>{$('#cup-list').innerHTML=tournamentList(input.value,[],true)};
}
// Never treat the live league order as a final ranking. Honours also cover
// national teams whose title arrays are empty in CyberFoot.
function podiums(only){
  const all=new Map();
  function add(y,k,position,t){
    if((only&&only!==k)||!w.cups[k]||!w.teams[t]||y>w.year||y<1)return;
    const key=y+'/'+k;
    if(!all.has(key))all.set(key,{y,k});
    const item=all.get(key);
    if(item[position]==null&&item.first!==t&&item.second!==t)item[position]=t;
  }
  for(const [y,k,a,b] of w.honours){add(y,k,'first',a);add(y,k,'second',b)}
  for(const [y,t,k] of w.titles)add(y,k,'first',t);
  for(const [y,k,t,,,,,,,place] of w.records){
    if(y<w.year&&w.cups[k]?.league&&(place===1||place===2))add(y,k,place===1?'first':'second',t);
  }
  // In an in-season snapshot only a completed final establishes both places.
  for(const [k,games] of Object.entries(byCup)){
    if((only&&only!==k)||!playoffFormat(k)||!games.length||all.get(w.year+'/'+k)?.second!=null)continue;
    const final=bracketFor(k,w.year,games,all.get(w.year+'/'+k)?.first)?.rounds.at(-1)?.ties[0];
    if(final?.winner==null||!final.legs.every(played))continue;
    add(w.year,k,'first',final.winner);add(w.year,k,'second',final.teams.find(t=>t!==final.winner));
  }
  return [...all.values()].filter(x=>x.first!=null).sort((a,b)=>b.y-a.y||cup(a.k).localeCompare(cup(b.k),'ru'));
}
function podiumCard({y,k,first,second},global=false){
  const side=(t,win)=>{
    const place=win?'1 место':'2 место';
    return t==null?`<div class="medal-team"><small>${place} · нет данных</small></div>`:
      go(clubPath(t,y),`${badge(t,32)}<div class="grow"><small class="${win?'gold':'rank'}">${place}</small><b>${name(t)}</b></div>`,'medal-team');
  };
  return `<section class="group podium">${go(cupPath(k,y),trophy(k,38)+`<b class="grow">${global?cup(k):'Сезон '+y}</b><span>›</span>`,'row')}<div>${side(first,true)}${side(second,false)}</div></section>`;
}
function champions(year,part=1){
  const list=podiums(),years=[...new Set(list.map(r=>r.y))],active=+year||years[0];
  const title='<h1>Чемпионы</h1>';
  if(!list.length)return title+empty('В этом снимке пока нет победителей.');
  const items=list.filter(r=>r.y===active),size=20,pages=Math.ceil(items.length/size);
  const page=Math.max(1,Math.min(+part||1,pages)),start=(page-1)*size;
  const link='champions/'+active;
  const navigation=pages>1?`<div class="podium-pages">${page>1?go(link+'/'+(page-1),'‹ Назад','link'):'<span></span>'}<small>${start+1}–${Math.min(start+size,items.length)} из ${items.length}</small>${page<pages?go(link+'/'+(page+1),'Далее ›','link'):'<span></span>'}</div>`:'';
  return title+tabs(years.map(y=>['champions/'+y,y]),link)+navigation+
    items.slice(start,start+size).map(r=>podiumCard(r,true)).join('')+navigation;
}
function competitionNav(id,y,section){
  const path=cupPath(id,y);
  const items=[['','Обзор'],['results','Результаты'],['calendar','Календарь'],['scorers','Бомбардиры'],['champions','Чемпионы']];
  return tournamentHeading(id,y)+`<div class="cup-nav">${items.map(([key,title])=>go(path+(key?'/'+key:''),title,key===section?'on':'')).join('')}</div>`;
}
function competitionSection(id,y,section){
  const live=y===w.year;
  if(section==='champions'){
    const list=podiums(id);
    return list.length?list.map(r=>podiumCard(r)).join(''):empty('Нет подтверждённых победителей.');
  }
  if(section==='scorers'){
    if(live)return group(leagueScorers(w.cups[id]).map(([i,n])=>person(i,`<b class="green">${n}</b><small>голы</small>`)),'В этом турнире пока нет бомбардиров.');
    const official=w.honours.filter(h=>h[0]===y&&h[1]===id&&h[4]&&h[6]>0);
    return (official.length?heading('Итоги турнира')+group(official.map(scorerRow)):'')+
      '<div id="archive-scorers">'+(seasonScans.has(y)?'<small>Читаю архив сезона…</small>':empty('Нет снимка с таблицей бомбардиров.'))+'</div>';
  }
  const calendar=section==='calendar';
  const list=live?byCup[id]||[]:seasonGames(y).filter(g=>g[1]===id);
  const games=calendar?(live?list.filter(g=>!played(g)):list):list.filter(played).reverse();
  return heading((calendar?(live?'Предстоящие матчи':'Календарь сезона'):'Результаты')+' · '+games.length)+
    (games.length?showGames(games):empty(calendar&&live?'Нет предстоящих матчей.':'В снимке нет матчей.'));
}
async function archiveScorers(id,y){
  const target=$('#archive-scorers'),scan=seasonScans.get(y);
  if(!target||!scan)return;
  const identity=cupKey(id,w.cups[id]);
  try{
    const old=(await snapshot(scan[0])).world;
    if(!target.isConnected)return;
    const key=competitionIndex(old).get(identity);
    const list=(old.cups[key]?.scorers||[]).filter(([i,n])=>old.players[i]&&n>0).sort((a,b)=>b[1]-a[1]);
    target.innerHTML=heading('На '+date(old.day,y))+group(list.map(([i,n])=>{
      const [who,t,,,nation]=old.players[i];
      return row(`snap/${scan[0]}/player/${i}`,portrait(nation),esc(who),esc(old.teams[t]?.name),goals(n));
    }),'В архиве нет таблицы бомбардиров.');
  }catch(error){target.innerHTML=empty('Не удалось открыть снимок сезона.')}
}

const cupPath=(id,year=w.year)=>`cup/${id}/${year}`;
const clubPath=(id,year=w.year)=>year===w.year?'club/'+id:`club/${id}/${year}`;
const seasonGames=year=>year===w.year?w.games.filter(played):archiveGames.filter(g=>g.year===year);
const includesClub=(g,id)=>g[2]===+id||g[3]===+id;
function quantity(n,one,few,many){
  const last=n%10,teen=n%100>=11&&n%100<=14;
  return n+' '+(teen?many:last===1?one:last>=2&&last<=4?few:many);
}
const matches=n=>quantity(n,'матч','матча','матчей');
const goals=n=>quantity(n,'гол','гола','голов');
const assists=n=>quantity(n,'передача','передачи','передач');
function placing(year,key,id,place){
  if(w.cups[key]?.league)return place>0?place+' место':'';
  const podium=w.honours.find(h=>h[0]===year&&h[1]===key);
  if(podium?.[2]===id||w.titles.some(t=>t[0]===year&&t[1]===id&&t[2]===key))return '1 место · Победитель';
  if(podium?.[3]===id)return '2 место · Финалист';
  if(!playoffFormat(key))return '';
  const cache=year+'/'+key;
  if(!tournamentResults.has(cache)){
    const games=year===w.year?byCup[key]||[]:seasonGames(year).filter(g=>g[1]===key);
    const champion=w.titles.find(t=>t[0]===year&&t[2]===key)?.[1];
    const rows=w.records.filter(r=>r[0]===year&&r[1]===key);
    tournamentResults.set(cache,knockoutResults(bracketFor(key,year,games,champion),games,rows));
  }
  return tournamentResults.get(cache).get(id)||'';
}
function resultLabel(year,key,id,place){
  const label=placing(year,key,id,place);
  if(!label)return `<b class="rank">${year===w.year?'Итог пока неизвестен':'Нет данных об итоге'}</b>`;
  const won=label.includes('Победитель')||place===1&&w.cups[key]?.league&&year<w.year;
  return `<b class="${won?'gold':'rank'}">${label}</b>`;
}
const formText=(v,d,l)=>`<span class="nowrap">${v} В</span> · <span class="nowrap">${d} Н</span> · <span class="nowrap">${l} П</span>`;
function recordText([year,c,id,pts,n,v,l,gf,ga,place]){
  const rank=resultLabel(year,c,id,place)+' · ';
  return `${rank}${matches(n)} · ${formText(v,n-v-l,l)} · <span class="nowrap">${gf}:${ga}</span>${w.cups[c]?.league?' · '+quantity(pts,'очко','очка','очков'):''}`;
}
function recordRows(records){
  return group(records.map(r=>row(cupPath(r[1],r[0]),tournamentBadge(r[1]),cup(r[1]),recordText(r))));
}
function seasonPage(year){
  year=+year;
  const rec=w.records.filter(r=>r[0]===year),jobs=w.career.filter(r=>r[0]===year);
  const scan=seasonScans.get(year),id=jobs.at(-1)?.[1]??scan?.[5]??w.mine;
  const scope=rec.filter(r=>r[2]===id),games=seasonGames(year).filter(g=>includesClub(g,id));
  const coach=jobs.map(([,t,n,v,l])=>`<section class="hero"><div class="eyebrow">${esc(w.coach)} · ${name(t)}</div>${stats([[n,'Матчи'],[v,'Победы'],[n-v-l,'Ничьи'],[l,'Поражения']])}</section>`).join('');
  const trophies=w.titles.filter(t=>t[0]===year&&t[5]).map(t=>row(cupPath(t[2],year),trophy(t[2]),cup(t[2]),name(t[1])));
  const competitions=new Set([...rec.map(r=>r[1]),...w.honours.filter(h=>h[0]===year).map(h=>h[1]),...w.titles.filter(t=>t[0]===year).map(t=>t[2])]);
  if(year===w.year)for(const k of Object.keys(byCup))competitions.add(k);
  const links=[...competitions].filter(k=>w.cups[k]).sort((a,b)=>Number(w.cups[b].league)-Number(w.cups[a].league)||cup(a).localeCompare(cup(b),'ru')).map(k=>{
    const champ=w.titles.find(t=>t[0]===year&&t[2]===k);
    return row(cupPath(k,year),tournamentBadge(k),cup(k),champ?'Победитель · '+name(champ[1]):'');
  });
  const top=w.honours.filter(h=>h[0]===year&&h[5]>=0).sort((a,b)=>b[6]-a[6]);
  const total=jobs.length===1&&jobs[0][1]===id?jobs[0][2]:null;
  const derived=games.filter(g=>g.derived).length;
  const count=total!=null&&games.length<total?`${games.length} из ${total}`:games.length;
  return `<div class="eyebrow">История сезона</div><h1>${year}</h1>`+coach+
    (year===w.year?`<p class="muted">Снимок на ${date(w.day,year)}</p>`:'')+
    (scope.length?heading('Итоги клуба')+recordRows(scope):'')+
    (trophies.length?heading('Трофеи тренера')+group(trophies):'')+
    (games.length?heading('Матчи клуба · '+count,year===w.year?'games/'+id+'/done':clubPath(id,year)) + (derived?`<small>По таблицам вычислено результатов: ${derived}</small>`:'') + showGames(games.slice(-3).reverse(),id):'')+
    (scan&&year!==w.year?group([row('snap/'+scan[0],'','Открыть снимок · '+date(scan[3],year),'Составы, таблицы и календарь на эту дату')]):'')+
    (links.length?heading('Турниры сезона · '+links.length)+group(links):'')+
    (top.length?heading('Бомбардиры турниров')+group(top.map(scorerRow)):'')+
    (!links.length&&!jobs.length&&!scan?empty('В сохранении нет итогов этого сезона.'):'')+heading('Другие сезоны','seasons');
}
function seasons(){
  const rows=years.map(y=>{
    const jobs=w.career.filter(r=>r[0]===y),trophies=w.titles.filter(t=>t[0]===y&&t[5]);
    const scan=seasonScans.get(y),id=jobs.at(-1)?.[1]??scan?.[5];
    const n=jobs.reduce((s,r)=>s+r[2],0);
    const source=y>w.year?scan:y<w.year-1?seasonScans.get(y+1):null;
    const link=source?`snap/${source[0]}/season/${y}`:'season/'+y;
    return row(link,'',`${y}${id!=null?' · '+name(id):''}`,jobs.length?`Матчи тренера: ${n} · Трофеи: ${trophies.length}`:'Открыть данные сезона','›');
  });
  return '<div class="eyebrow">Сезоны и архив</div><h1>История карьеры</h1><p class="muted">Итоги взяты из записей CyberFoot. Доступны только матчи, сохранившиеся в игре или в архиве.</p>'+group(rows)+heading('Архив снимков','archive');
}
function playoffBracket(id,year,games,champion){
  const data=bracketFor(id,year,games,champion);
  if(!data)return '';
  const {rounds,extra,bronze,format,finalists,unclassified}=data;
  const title=n=>n===1?'Финал':n===2?'Полуфинал':`1/${n} финала`;
  function card({teams,legs,total,winner,inferredPens},legCount=legs.length){
    const sides=teams.map(t=>go(clubPath(t,year),`${badge(t,18)}<span>${name(t)}</span>`,t===winner?'ko-team green':'ko-team')).join('');
    const numbers=(a,b)=>`<span>${a}</span><span>${b}</span>`;
    const scores=legs.map((g,i)=>go('match/'+g.index,!played(g)?numbers('–','–'):i?numbers(g[5],g[4]):numbers(g[4],g[5]),'ko-leg')).join('');
    const pending=legs.length<legCount?`<span class="ko-leg">${numbers('–','–')}</span>`:'';
    const aggregate=legCount===2?`<b class="ko-total">${total?numbers(...total):numbers('–','–')}</b>`:'';
    const last=legs.at(-1),pens=penaltyScore(last);
    // Display the kicks in the same team order as the two rows.
    const result=pens?(last[2]===teams[0]?pens:[pens[1],pens[0]]).join(':'):'';
    const note=last.cupResult?'Счёт вычислен по статистике':pens?`Пенальти · ${result}`:inferredPens?'Пенальти · по правилам игры':'';
    return `<div class="ko-slot"><div class="ko-card"><div class="ko-pair"><div class="grow">${sides}</div>${scores}${pending}${aggregate}</div>${note?go('match/'+last.index,note,'ko-note'):''}</div></div>`;
  }
  const final=rounds.at(-1).ties[0];
  const featured=final?.legs.at(-1);
  const headline=featured?go('match/'+featured.index,`<small>Финал · ${featured.cupResult?'счёт вычислен по статистике':date(featured[0],year)}${format.doubleFinal?(final.legs.length>1?' · ответный матч':' · первый матч'):''}</small><b>${name(featured[2])} ${played(featured)?featured[4]+' : '+featured[5]:'—'} ${name(featured[3])}</b>`,'ko-final'):
    finalists?`<div class="ko-final"><small>Финал · счёт не сохранился</small>${name(finalists[0])} — ${name(finalists[1])}</div>`:'';
  const hasGames=extra.length||rounds.some(r=>r.ties.length);
  const missing=r=>`<div class="ko-pending">${r.size===1&&finalists?finalists.map(t=>go(clubPath(t,year),badge(t,20)+name(t),'ko-team')).join(''):'Пары пока неизвестны'}</div>`;
  const grid=rounds.map((r,i)=>{
    const columns=!r.ties.length?'':r.legs===1?'Счёт':'<b>1</b><b>2</b><b>Σ</b>';
    return `<section class="ko-round${r.linked?' ko-next':''}${rounds[i-1]?.linked?' ko-prev':''}"><div class="ko-title">${title(r.size)}<span>${columns}</span></div><div class="ko-ties">${r.ties.length?r.ties.map(t=>card(t,r.legs)).join(''):missing(r)}</div></section>`;
  }).join('');
  const scroll=`<div class="ko-scroll"><div class="ko-grid">${grid}</div></div>`;
  if(!hasGames)return `<details class="ko-empty"><summary>Сетка плей-офф</summary>${headline}<p class="muted ko-help">В снимке нет матчей плей-офф. Показана примерная схема заключительных раундов.</p>${scroll}</details>`;
  const prelim=extra.length?`<details class="ko-extra" ${rounds[0].ties.length?'':'open'}><summary>${format.clubWorld?'Предварительный раунд':'Стыковые матчи'} · ${extra.length}</summary>${extra.map(t=>card(t,format.double?2:1)).join('')}</details>`:'';
  const medals=bronze?heading('Матч за 3-е место')+card(bronze):unclassified.length?heading('Матчи за медали')+'<small>Не удалось отличить финал от матча за 3-е место.</small>'+unclassified.map(t=>card(t)).join(''):'';
  return heading('Сетка плей-офф')+headline+prelim+
    `<p class="muted ko-help">${format.double?'Σ — сумма двух игр. ':''}Победитель выделен зелёным. Нажмите на счёт для подробностей.</p>`+scroll+medals;
}
function historicalCompetition(id,year){
  const c=w.cups[id],rows=w.records.filter(r=>r[0]===year&&r[1]===id);
  const games=seasonGames(year).filter(g=>g[1]===id).reverse();
  const champ=w.titles.find(t=>t[0]===year&&t[2]===id);
  const honours=w.honours.filter(h=>h[0]===year&&h[1]===id).sort((a,b)=>b[6]-a[6]);
  const groups=(c.historyTables||[]).filter(s=>s.year===year);
  let html='';
  if(champ)html+=`<section class="hero champion">${badge(champ[1],54)}<div class="grow"><div class="eyebrow">Победитель · ${year}</div><h2>${name(champ[1])}</h2></div></section>`;
  html+=playoffBracket(id,year,games,champ?.[1]);
  if(c.league&&rows.length){
    const ordered=rows.sort((a,b)=>a[9]-b[9]);
    const data=Object.fromEntries(ordered.map(r=>[r[2],r.slice(3,9)]));
    html+=heading('Итоговая таблица · '+year)+tableRows(data,true,ordered.map(r=>r[2]),year);
  }
  for(const stage of groups)html+=renderStage(stage,year);
  if(!c.league&&rows.length)html+=heading('Итоги команд')+group(rows.map(r=>row(clubPath(r[2],year),badge(r[2]),name(r[2]),recordText(r))));
  if(!rows.length&&!champ&&!games.length&&!groups.length&&!honours.length)html+=empty('Нет данных турнира за этот сезон.');
  return html+heading('Сезон '+year,'season/'+year);
}
function competition(id,year=w.year,section=''){
  const c=w.cups[id];if(!c)return empty('Турнир отсутствует в этом снимке');
  year=+year;
  const header=competitionNav(id,year,section);
  if(section)return header+competitionSection(id,year,section);
  if(year!==w.year)return header+historicalCompetition(id,year);
  const games=byCup[id]||[],done=games.filter(played);
  const past=[...new Set([...w.records,...w.honours].filter(r=>r[1]===id).map(r=>r[0]).concat(archiveGames.filter(g=>g[1]===id).map(g=>g.year)))].filter(y=>y<year).sort((a,b)=>b-a);
  return header+`<div class="card">${stats([[done.length,'Сыграно'],[done.reduce((n,g)=>n+g[4]+g[5],0),'Голы'],[games.length-done.length,'Впереди']])}</div>`+
    (past.length?group(past.map(y=>row(cupPath(id,y),'','Итоги · '+y,''))):'')+playoffBracket(id,year,games,w.titles.find(t=>t[0]===year&&t[2]===id)?.[1])+table(id);
}
function club(id,year=w.year,openYears=[]){
  if(!w.teams[id])return empty('Команда отсутствует в этом снимке');
  id=+id;
  const selected=+year;
  const t=team(id),gs=byTeam[id]||[],l=leagues[id];
  const seasons=new Set([w.year]);
  for(const r of w.records)if(r[2]===id)seasons.add(r[0]);
  for(const a of w.titles)if(!a[5]&&a[1]===id)seasons.add(a[0]);
  if(selected!==w.year)seasons.add(selected);
  const buttons=[...seasons].sort((a,b)=>(b===selected)-(a===selected)||b-a).map(y=>{
    const rows=clubRecords(y,id);
    const [n,v,l]=rows.length?seasonTotals(rows):matchTotals(id,seasonGames(y).filter(g=>includesClub(g,id)));
    return seasonPanel({y,t:id,n,v,l},rows,openYears,false);
  });
  const current=managersByTeam.get(id)||[];
  const lent=Object.keys(w.loans||{}).filter(i=>loanOwner(i)===id&&player(i));
  const staff=archiveStaff.get(id)||[];
  return `<section class="hero club-head">${profileFlag(t.country)}<div class="flex">${t.national?portrait(t.country,58):badge(id,58)}<div class="grow"><span class="eyebrow">${country(t.country)} · ${w.year}</span><h1>${name(id)}</h1><small>${esc(t.stadium)}</small></div></div>${summary(id,gs)}</section>`+
    (current.length?group(current.map(i=>managerRow(i,'Главный тренер',id))):staff.length?archivedRows(id,w.year):!w.managers?.length?missingManagers():'')+
    (l?group([row('cup/'+l,tournamentBadge(l),cup(l),'Таблица и результаты')]):'')+
    tabs([['games/'+id+'/done','Результаты'],['games/'+id+'/next','Календарь'],['moves/'+id,'Трансферы']],undefined,'club-tabs')+
    heading('Сезоны')+group(buttons)+trophyList(id)+
    (w.managers?.length||staff.length?heading('Тренеры','teamManagers/'+id,'История →')+(staff.length?'':teamHistory(id,true)):'')+
    heading('Состав · '+t.members.length)+roster(t.members)+academySection(id)+
    (lent.length?heading('Отданы в аренду · '+lent.length)+roster(lent,true):'');
}
function scorerId(h){
  const ids=(peopleByName.get(h[4])||[]).filter(i=>player(i)[9].some(r=>r[0]===h[0]&&r[1]===h[5]));
  return ids.length===1?ids[0]:null;
}
function scorerRow(h){
  const id=scorerId(h),desc=`${cup(h[1])} · ${name(h[5])} · ${goals(h[6])}`;
  return id?row('player/'+id,portrait(player(id)[4]),esc(h[4]),desc):`<div class="row"><div class="grow"><b>${esc(h[4])}</b><small>${desc}</small></div></div>`;
}
function playerNumbers(rows){
  const values=rows.reduce((a,r)=>a.map((n,i)=>n+r[i+2]),[0,0,0,0,0]);
  return `<div class="player-numbers">${['Матчи','Голы','Ассисты','ЖК','КК'].map((label,i)=>
    `<div><strong>${values[i]}</strong><span>${label}</span></div>`).join('')}</div>`;
}
function playerWins(year,club){
  if(club==null||year>=w.year)return [];
  return [...new Set(w.titles.filter(t=>t[0]===year&&t[1]===club&&!t[5]&&w.cups[t[2]]).map(t=>t[2]))];
}
function playerCupRows(year,t,rows){
  const lines=rows.filter(r=>r.team===t);
  if(!lines.length)return '';
  return `<div class="player-cups"><div><span>Турнир</span><span>Матчи</span><span>Голы</span></div>`+
    lines.map(r=>go(cupPath(r.key,year),`<span>${tournamentBadge(r.key,26)}${cup(r.key)}</span><b>${r.apps}</b><b>${r.goals}</b>`)).join('')+'</div>';
}
function playerSeasonBody(id,y,info){
  const records=player(id)[9].filter(r=>r[0]===y);
  return records.map(r=>{
    const t=r[1],lines=info?.lines.filter(l=>l.team===t)||[];
    const partial=lines.length&&(lines.reduce((n,l)=>n+l.apps,0)!==r[2]||lines.reduce((n,l)=>n+l.goals,0)!==r[3]);
    const title=team(t).national?'Сборная':'Клуб';
    return `<div class="player-team">${go(clubPath(t,y),badge(t,30)+`<div class="grow"><small>${title}</small><b>${name(t)}</b></div><span>›</span>`,'flex')}${playerNumbers([r])}`+
      (partial?`<small>По турнирам — на ${date(info.day,y)}. Сезонные итоги выше полные.</small>`:'')+
      playerCupRows(y,t,lines)+'</div>';
  }).join('');
}
function playerYear(id,y,records,open){
  const info=seasonDetails.get(id+'/'+y);
  const clubs=records.filter(r=>!team(r[1]).national).map(r=>r[1]);
  const teams=clubs.length?clubs:records.map(r=>r[1]);
  const marks=teams.slice(0,3).map(t=>badge(t,25)).join('');
  const line=teams.length===1?name(teams[0]):teams.map(name).join(' · ');
  return `<div class="club-season player-season">
    <button class="row season-button" data-person="${esc(id)}" data-season="${y}" aria-expanded="${open}" aria-controls="season-${y}">
      <strong>Сезон ${y}</strong>${marks}<b class="grow">${line}</b><span class="season-chevron" aria-hidden="true"></span>
      ${playerNumbers(records)}
    </button>
    <div class="season-panel" id="season-${y}"${open?'':' inert'}><div><section class="club-focus">${playerSeasonBody(id,y,info)}</section></div></div>
  </div>`;
}
// Resolve the player again in each season. Keep only the verified rows.
async function playerSeasonInfo(id,y){
  const key=id+'/'+y,source=w,scan=seasonScans.get(y);
  if(seasonDetails.has(key))return seasonDetails.get(key);
  if(!scan||y>=w.year)return;
  const old=(await snapshot(scan[0])).world;
  if(w!==source||old.year!==y)return;
  const info={day:old.day,lines:playerCompetitions(old,w,id),club:y===w.year-1?previousRoster.get(id):seasonRoster(old,w).get(id)};
  seasonDetails.set(key,info);
  return info;
}
async function loadPlayerYear(button){
  const id=button.dataset.person,y=+button.dataset.season;
  if(seasonDetails.has(id+'/'+y)||button.dataset.loading)return;
  button.dataset.loading='1';
  try{
    const info=await playerSeasonInfo(id,y);
    if(info&&button.isConnected)button.nextElementSibling.querySelector('.club-focus').innerHTML=playerSeasonBody(id,y,info);
  }catch(error){console.warn('Нет календаря игрока',error)}
  finally{delete button.dataset.loading}
}
function playerAwards(id){
  const [n,,,,,,,,,hist]=player(id),clubs=[],national=[];
  const years=new Set(hist.map(r=>r[0]));
  if(previousRoster.has(id))years.add(w.year-1);
  for(const y of [...years].sort((a,b)=>b-a)){
    const info=seasonDetails.get(id+'/'+y);
    const club=y===w.year-1?previousRoster.get(id):info?.club;
    const inferred=club==null&&y<w.year?seasonParticipation(w,hist,y):null;
    const winner=club??inferred?.club;
    for(const k of playerWins(y,winner)){
      if(inferred&&!inferred.competitions.has(k))continue;
      clubs.push([y,winner,k,!!inferred]);
    }
    // Some national teams have no roll of trophies. Match the tournament's
    // champion to this player's verified appearances, not to nationality.
    const seen=new Set();
    for(const line of info?.lines||[]){
      const {team:t,key:k,apps}=line;
      if(!team(t).national||!apps||seen.has(k))continue;
      if(!w.honours.some(h=>h[0]===y&&h[1]===k&&h[2]===t)&&!playerWins(y,t).includes(k))continue;
      seen.add(k);national.push([y,t,k]);
    }
  }
  const honours=w.honours.filter(h=>h[4]===n&&scorerId(h)===id).sort((a,b)=>b[0]-a[0]);
  const medals=(title,list,blank)=>heading(title+' · '+list.length)+group(list.map(([y,t,k,inferred])=>
    row(cupPath(k,y),trophy(k,52),cup(k),`<b class="gold">${y}</b> · ${name(t)}${inferred?' · По статистике сезона':''}`,badge(t,30))),blank);
  return medals('С клубами',clubs,'Нет подтверждённых клубных трофеев.')+
    medals('Со сборной',national,'Нет подтверждённых трофеев сборной.')+
    heading('Отметки в турнирах · '+honours.length)+group(honours.map(h=>row(cupPath(h[1],h[0]),tournamentBadge(h[1],40),cup(h[1]),`${h[0]} · ${name(h[5])} · ${goals(h[6])}`)),'В итогах турниров нет отметок игрока.')+
    '<small class="awards-note">Клубные трофеи — по составу в последнем снимке сезона. Если состав неизвестен, участие в турнире можно вычислить по числу матчей игрока и клуба. Для сборной учитываются матчи игрока в выигранном турнире.</small>';
}
async function loadPlayerAwards(id){
  const panel=$('#player-awards');
  if(!panel)return;
  const years=[...new Set(player(id)[9].map(r=>r[0]))].filter(y=>y<w.year&&seasonScans.has(y)&&!seasonDetails.has(id+'/'+y));
  if(!years.length)return;
  const status=panel.querySelector('.award-status');
  status.textContent='Проверяю архив сезонов…';
  const source=w,token=generation;
  let failed=false,next=0;
  async function worker(){
    while(next<years.length){
      const y=years[next++];
      if(!panel.isConnected||w!==source||token!==generation)return;
      try{await playerSeasonInfo(id,y)}catch(error){failed=true;console.warn('Нет снимка сезона',error)}
    }
  }
  // Two readers use the snapshot cache without accumulating every parsed world at once.
  await Promise.all([worker(),worker()]);
  if(panel.isConnected&&w===source&&token===generation){
    panel.querySelector('.award-body').innerHTML=playerAwards(id);
    status.textContent=failed?'Часть сезонов не удалось проверить.':'';
  }
}
function profileFlag(nation){return Number.isInteger(nation)&&flags[nation]?`<img class="player-flag" src="flags/${nation}.webp" alt="">`:''}
function playerOrigin(id){
  const o=youthOriginsMap.get(String(id));
  return o?go('club/'+o.club,`${badge(o.club,26)}<span><b>Воспитанник академии ${name(o.club)}</b><small>Молодёжный состав · сезон ${o.year}</small></span>`,'player-origin'):'';
}
function profile(id,tab='seasons',openYears=[]){
  id=String(id);
  const person=player(id);
  if(!person)return empty('Игрок отсутствует в этом снимке');
  const [n,cl,age,p,nation,power,,,ratings,hist]=person;
  const base='player/'+id,awards=tab==='awards';
  const flag=profileFlag(nation);
  const head=`<section class="hero player-head">${flag}<div class="player-identity"><div class="eyebrow">${country(nation)} · ${ageText(age)} · ${roleNames[p]||'—'}</div><h1>${esc(n)}</h1>${playerOrigin(id)}</div><div class="player-power"><strong>${power}</strong><span>Сила</span></div></section>`+
    tabs([[base,'Сезоны'],[base+'/awards','Награды']],awards?base+'/awards':base);
  if(!seasonDetails.has(id+'/'+w.year))seasonDetails.set(id+'/'+w.year,{lines:playerCompetitions(w,w,id),day:w.day});
  if(awards)return head+`<section id="player-awards"><small class="award-status"></small><div class="award-body">${playerAwards(id)}</div></section>`;
  const owner=loanOwner(id);
  const history=[...loanMoves].filter(([m])=>m[1]===n&&m[7]===nation&&m[8]===age&&m[9]===p);
  const unique=peopleByName.get(n)?.filter(i=>player(i)[4]===nation&&player(i)[2]===age&&player(i)[3]===p).length===1;
  const loans=unique&&history.length?heading('Аренда · '+w.year)+history.map(([m])=>moveRow(m)).join(''):'';
  const years=[...new Set(hist.map(r=>r[0]))].sort((a,b)=>b-a);
  const seasons=years.map(y=>playerYear(id,y,hist.filter(r=>r[0]===y),openYears.includes(String(y))));
  const recent=ratings.slice(-12);
  return head+(w.teams[cl]&&!team(cl).national?group([clubRow(cl),...(owner==null?[]:[row('club/'+owner,badge(owner),name(owner),'Аренда · клуб-владелец')])]):'')+
    `<section class="player-total"><b>Всего за карьеру</b>${playerNumbers(hist)}</section>`+
    group(seasons,'В сохранении пока нет записей о выступлениях.')+loans+
    (recent.length?heading('Оценки за матчи')+`<div class="card chart">${recent.map(([day,r])=>`<div>${r.toFixed(1)}<i style="height:${Math.round(r*8)}px"></i>${date(day).split(' ')[0]}</div>`).join('')}</div>`:'');
}
function titleGroups(id){
  const groups=new Map();
  for(const t of w.titles){
    if(id!=null?(t[5]||t[1]!==+id):!t[5])continue;
    const key=t[2];
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(t);
  }
  return [...groups.values()].map(list=>list.sort((a,b)=>b[0]-a[0])).sort((a,b)=>b.length-a.length||b[0][0]-a[0][0]);
}
function trophyList(id){
  const groups=titleGroups(id),count=groups.reduce((sum,g)=>sum+g.length,0);
  if(!count)return id!=null?'':heading('Трофеи')+empty('В сохранении пока нет записей о трофеях.');
  const path='silverware/'+(id??'coach');
  const tiles=groups.map((list,i)=>{
    const [, ,key,type]=list[0];
    const label=w.cups[key]?cup(key):`Тип турнира ${type}`;
    return go(path+'/'+i,`${trophy(key,50)||'<span>🏆</span>'}<strong>×${list.length}</strong><small>${label}</small>`,'award');
  });
  return heading('Трофеи · '+count,path,'Все →')+`<div class="award-strip">${tiles.join('')}</div>`;
}
function silverware(owner,which){
  const id=owner==='coach'?null:+owner,groups=titleGroups(id);
  const selected=which==null?groups:[groups[+which]||[]];
  return `<div class="eyebrow">${id==null?esc(w.coach):name(id)}</div><h1>Трофеи</h1>`+
    selected.map(list=>{
      if(!list.length)return '';
      const key=list[0][2];
      return heading(cup(key)+' · '+list.length)+group(list.map(([y,t,c])=>row(cupPath(c,y),trophy(c),`${y} · ${name(t)}`,cup(c))));
    }).join('');
}

function moveSummary(list){
  const season=list.filter(m=>m[4]===w.year);
  const cross=season.filter(m=>m[6]).length;
  return `${w.year} · За сезон: ${season.length-cross} · Межсезонье: ${cross}`;
}
function ageText(age){
  const last=age%10;
  return age+' '+(age%100>=11&&age%100<=14?'лет':last===1?'год':last>=2&&last<=4?'года':'лет');
}
function moveRow(m){
  const [p,n,a,b,yr,d,cross,nation,age,position,scan]=m;
  const ids=(peopleByName.get(n)||[]).filter(i=>{
    const q=player(i);
    return q[4]===nation&&q[2]===age+w.year-yr&&q[3]===position;
  });
  const path=ids.length===1?'player/'+ids[0]:scan?`snap/${scan}/player/${p}`:null;
  const who=portrait(nation,26)+`<span><b>${esc(n)}</b><small>${pos[position]||''} · ${ageText(age)}</small></span>`;
  const fee=fees.get(m);
  const loan=loanMoves.get(m);
  const price=loan?`<b class="loan-mark ${loan.kind}">${loan.kind==='loan'?'Аренда':'Возврат из аренды'}</b>${loan.estimated?'<small>По снимкам · вероятно</small>':''}`:fee?`<strong>≈ ${fee.amount.toLocaleString('ru-RU')}</strong><small>по ${fee.buy?'расходам':'доходам'} клуба</small>`:'<small>Сумма неизвестна</small>';
  const club=t=>go('club/'+t,badge(t,33)+`<span>${name(t)}</span>`,'transfer-club');
  const when=cross?`Межсезонье · ${yr-1} → ${yr}`:`Обнаружен ${date(d,yr)}`;
  return `<article class="transfer"><div class="transfer-top">${path?go(path,who,'transfer-player'):`<div class="transfer-player">${who}</div>`}<div class="transfer-price">${price}</div></div>`+
    `<div class="transfer-route">${club(a)}<span aria-label="перешёл в">→</span>${club(b)}</div><small>${when}</small></article>`;
}
let transferList=[],transferOffset=0,transferRow,transferSource=[];
function searchKey(s){
  return String(s??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').replace(/ё/g,'е').trim();
}
const normalizeTransfer=searchKey;
function transferMatches(m,q){
  return normalizeTransfer([m[1],team(m[2]).name,team(m[3]).name].join(' ')).includes(q);
}
function setupTransferSearch(restore){
  const input=$('#transfer-search');
  if(input){
    input.oninput=()=>{
      const query=normalizeTransfer(input.value.trim());
      const filtered=query?transferSource.filter(m=>transferMatches(m,query)):transferSource;
      $('#transfer-results').innerHTML=transferRows(filtered,moveRow,'Ничего не найдено.');
      $('#transfer-count').textContent=query?'Найдено: '+filtered.length:'';
    };
    if(restore?.query){input.value=restore.query;input.oninput()}
  }
  if(restore?.limit>transferOffset&&$('#transfer-list')){
    const list=$('#transfer-list');
    while(transferOffset<Math.min(restore.limit,transferList.length))list.insertAdjacentHTML('beforeend',transferChunk());
    if(transferOffset>=transferList.length)$('[data-go="transfer-more"]')?.remove();
  }
}
function transferChunk(){
  const chunk=transferList.slice(transferOffset,transferOffset+40);
  transferOffset+=chunk.length;
  return chunk.map(transferRow).join('');
}
function transferRows(list,fn,message){
  transferList=list;transferOffset=0;transferRow=fn;
  if(!list.length)return empty(message);
  return `<div id="transfer-list" class="${fn===moveRow?'transfer-cards':'group'}">${transferChunk()}</div>`+
    (list.length>transferOffset?go('transfer-more','Показать ещё','primary'):'');
}
function retirementRow(m){
  const [id,n,club,year,day,nation,age,scan]=m;
  const when=m[8]===null?`${year-1} → ${year}`:date(day,year);
  const status=exits.promoted.has(m)?'Завершил карьеру · стал тренером':'Завершил карьеру';
  return row(`snap/${scan}/player/${id}`,portrait(nation),esc(n),`${name(club)} · ${ageText(age)}<br>${status} · ${when}`);
}
function coachingRow({name:n,nation,year,team:t,player:p}){
  const desc=`Стал тренером · ${year}<br>`+(t>=0&&w.teams[t]?`Сейчас: ${name(t)}`:'Без клуба');
  if(p)return row(`snap/${p[7]}/player/${p[0]}`,portrait(nation),esc(n),desc);
  return `<div class="row">${portrait(nation)}<div class="grow"><b>${esc(n)}</b><small>${desc}</small></div></div>`;
}
function transfers(id,tab='season'){
  const base='moves/'+(id||'')+'/';
  const [kind,direction]=tab.split('-');
  const byClub=m=>!id||m[2]==id;
  const annual=m=>m[4]===w.year&&(byClub(m)||m[3]==id);
  const list=moves.filter(annual),cross=list.filter(m=>m[6]),regular=list.filter(m=>!m[6]);
  const retired=exits.retired.filter(m=>m[3]===w.year&&byClub(m));
  const unknown=exits.unknown.filter(m=>m[3]===w.year&&byClub(m));
  const coaches=exits.coaches.filter(c=>c.year===w.year&&(!id||c.player?.[2]==id||c.team==id));
  const links=[[base+'season','За сезон · '+regular.length],[base+'cross','Межсезонье · '+cross.length],
    [base+'retired','Завершили · '+retired.length],[base+'coaches','Стали тренерами · '+coaches.length]];
  const seasons=[...seasonScans].sort(([a],[b])=>b-a).map(([year,r])=>year===w.year?
    `<button class="on" aria-current="true">${year}</button>`:go(`snap/${r[0]}/${base}${tab}`,year));
  const head='<h1>Трансферы</h1>'+`<div class="transfer-season">${id?badge(id,34):''}<b>${id?name(id):'Все клубы'}</b><div class="tabs">${seasons.join('')}</div></div>`+
    `<div class="transfer-tabs">${tabs(links,base+kind)}</div>`;
  if(kind==='coaches')return head+'<p class="muted">Год начала тренерской карьеры и текущий клуб по данным игры.</p>'+transferRows(coaches,coachingRow,w.formerPlayers?'За этот сезон новых тренеров нет.':'В этом снимке нет данных о тренерах.');
  const note='<p class="muted">Завершение карьеры предполагается по исчезновению игрока из составов.</p>';
  if(kind==='retired')return head+note+transferRows(retired,retirementRow,'Завершений карьеры за сезон не обнаружено.');
  const all=kind==='cross'?cross:regular;
  const incoming=all.filter(m=>m[3]==id),outgoing=all.filter(m=>m[2]==id);
  const loanList=all.filter(m=>loanMoves.has(m));
  const displayed=direction==='in'?incoming:direction==='out'?outgoing:direction==='loans'?loanList:all;
  const path=base+kind;
  const options=[[path,'Все']];
  if(id)options.push([path+'-in','Пришли · '+incoming.length],[path+'-out','Ушли · '+outgoing.length]);
  if(loanList.length||direction==='loans')options.push([path+'-loans','Аренды · '+loanList.length]);
  const filters=options.length>1?`<div class="move-filter">${tabs(options,base+tab)}</div>`:'';
  transferSource=displayed;
  const sameSlot=index.filter(a=>a[1]===current?.[1]);
  const noHistory=kind!=='coaches'&&sameSlot.length<2;
  const missingScans=noHistory?empty(`Сделки и межсезонные переходы вычисляются по двум и более снимкам одного сейва. В архиве этого сейва сейчас ${sameSlot.length} снимок, снимков прошлых сезонов нет. Сначала сохранись в CyberFoot, затем нажми кнопку ниже — Companion сравнит снимки и покажет трансферы.`)+update():'';
  const totals=w.transferTotals;
  const finance=kind==='season'&&totals&&(!id||id==totals[0])?`<div class="transfer-finance"><small>${name(totals[0])} · ${w.year}</small><div><span>Покупки <b>${totals[1].toLocaleString('ru-RU')}</b></span><span>Продажи <b>${totals[2].toLocaleString('ru-RU')}</b></span></div></div>`:'';
  if(noHistory&&kind!=='season')return head+filters+missingScans+finance;
  if(noHistory)return head+filters+missingScans+finance+
    (coaches.length?heading('Стали тренерами · '+coaches.length,base+'coaches','Все →')+group(coaches.slice(0,3).map(coachingRow)):'');
  const searchBox=displayed.length>10?'<input type="search" id="transfer-search" placeholder="Игрок или клуб" aria-label="Игрок или клуб"><small id="transfer-count"></small>':'';
  const recent=retired.filter(m=>m[8]!==null);
  return head+filters+finance+searchBox+'<div id="transfer-results">'+transferRows(displayed,moveRow,'За выбранный период трансферов не найдено.')+'</div>'+
    (kind==='season'&&displayed.some(m=>fees.has(m))?'<p class="muted">≈ Сумма рассчитана по финансам клуба, если между снимками замечена одна покупка или одна продажа. Часть сделок могла не попасть в архив.</p>':'')+
    (kind==='season'&&!direction&&recent.length?heading('Завершили карьеру',base+'retired','Все →')+group(recent.slice(0,3).map(retirementRow)):'')+
    (kind==='season'&&!direction&&unknown.length?heading('Исчезли из списка игроков')+group(unknown.map(([p,n,c,y,d,nation,age,scan])=>row(`snap/${scan}/player/${p}`,portrait(nation),esc(n),`${name(c)} · ${ageText(age)}<br>Причина неизвестна · ${date(d,y)}`))):'');
}
// Keep each club spell separate when the coach changes jobs mid-season.
// Manager IDs are local to the loaded snapshot. History is taken directly
// from the game's season records, including separate national appointments.
let managersByTeam,managerHistory,managerIndex,managerLimit,archiveStaff=new Map();
function archivedStaff(old,latest,scan){
  const staff=new Map();
  for(const [i,[n,c,,,,rows]] of (latest.managers||[]).entries()){
    const seen=new Set();
    for(const [year,t,num] of rows){
      if(!num||year>old.year||!old.teams[t]||old.teams[t].name!==latest.teams[t]?.name||seen.has(year+'/'+t))continue;
      seen.add(year+'/'+t);
      if(!staff.has(t))staff.set(t,[]);
      staff.get(t).push({n,c,year,path:`snap/${scan}/manager/${i}`});
    }
  }
  for(const rows of staff.values())rows.sort((a,b)=>b.year-a.year);
  return staff;
}
function archivedRows(id,year){
  const rows=(archiveStaff.get(+id)||[]).filter(r=>!year||r.year===year);
  return rows.length?group(rows.map(r=>row(r.path,portrait(r.c),esc(r.n),`Тренер · ${r.year} · по истории сезона`))):'';
}
function prepareManagers(){
  managersByTeam=new Map();managerHistory=new Map();managerIndex=[];
  for(const [i,m] of (w.managers||[]).entries()){
    const [n,c,club,national,previous,spells]=m;
    const current=[club,national].filter(t=>t>=0&&w.teams[t]);
    for(const t of current){
      if(!managersByTeam.has(t))managersByTeam.set(t,[]);
      managersByTeam.get(t).push(i);
    }
    const teams=new Set([...current,previous,...spells.map(r=>r[1])]);
    for(const t of teams){
      if(t<0||!w.teams[t])continue;
      if(!managerHistory.has(t))managerHistory.set(t,[]);
      const rows=spells.filter(r=>r[1]===t).sort((a,b)=>b[0]-a[0]);
      managerHistory.get(t).push({i,rows,active:current.includes(t)});
    }
    managerIndex.push({i,text:normalizeTransfer([n,w.countries[c],...current.map(t=>team(t).name)].join(' '))});
  }
  for(const entries of managerHistory.values())entries.sort((a,b)=>Number(b.active)-Number(a.active)||(b.rows[0]?.[0]||0)-(a.rows[0]?.[0]||0));
}
function seasonCoaches(t,y){
  if(archiveStaff.has(t))return archivedRows(t,y);
  const entries=(managerHistory.get(t)||[]).filter(e=>e.rows.some(r=>r[0]===y));
  return entries.length?group(entries.map(e=>managerRow(e.i,'Тренер · '+y,t))):'';
}
function seasonManagerNames(t,y){
  if(archiveStaff.has(t))return archiveStaff.get(t).filter(r=>r.year===y).map(r=>esc(r.n)).join(' · ');
  const entries=(managerHistory.get(t)||[]).filter(e=>e.rows.some(r=>r[0]===y)||e.active&&y===w.year);
  return entries.map(e=>esc(w.managers[e.i][0])).join(' · ');
}
function managerRow(i,desc,teamId){
  const [n,c,club,national]=w.managers[i];
  const teams=[club,national].filter(t=>t>=0&&w.teams[t]);
  return row('manager/'+i,portrait(c),esc(n),desc||teams.map(name).join(' · ')||'Без команды',teamId!=null||teams.length?badge(teamId??teams[0],30):'›');
}
function missingManagers(){
  return empty('В этом снимке нет списка тренеров. Обновите сохранение на главной странице, чтобы прочитать его из игры.')+go('home','На главную →','link');
}
function teamHistory(id,brief=false){
  if(!w.managers?.length)return archivedRows(id)||missingManagers();
  const entries=managerHistory.get(+id)||[];
  if(brief){
    const past=entries.filter(e=>!e.active);
    return past.length?group(past.slice(0,3).map(e=>managerRow(e.i,e.rows.length?'Последний сезон · '+e.rows[0][0]:'Ранее тренировал команду',id))):
      `<small>${entries.length?'В истории пока один тренер.':'Нет записей в снимке.'}</small>`;
  }
  return group(entries.map(({i,rows,active})=>{
    const seasons=[...new Set(rows.map(r=>r[0]))];
    const desc=seasons.map(y=>{
      const [n,v,l]=rows.filter(r=>r[0]===y).reduce((sum,r)=>sum.map((a,j)=>a+r[j+2]),[0,0,0]);
      return `${y} · ${matches(n)} · ${formText(v,n-v-l,l)}`;
    });
    const status=active?'<b class="green">Сейчас</b>':'Бывший тренер';
    return managerRow(i,[status,...desc].join('<br>'),id);
  }),'В этом снимке нет истории тренеров команды.');
}
function teamManagers(id){
  return '<h1>История тренеров</h1>'+group([clubRow(id)])+heading('Тренеры')+teamHistory(id)+
    '<p class="muted">Показаны сезоны с матчами и известные назначения. Внутри сезона порядок смен и причины ухода могут быть неизвестны.</p>';
}
function managers(){
  return '<h1>Тренеры</h1>'+(w.managers?.length?`<input type="search" id="manager-query" placeholder="Тренер, команда или страна" aria-label="Поиск тренеров"><small id="manager-count"></small><div id="manager-list" class="group"></div><div id="manager-next"></div>`:missingManagers());
}
function setupManagers(restore){
  const input=$('#manager-query');
  input.value=restore?.managerQuery||'';
  const update=(limit=50)=>{
    const q=normalizeTransfer(input.value.trim());
    const filtered=managerIndex.filter(e=>e.text.includes(q));
    managerLimit=limit;
    $('#manager-count').textContent='Найдено: '+filtered.length;
    $('#manager-list').innerHTML=filtered.slice(0,limit).map(e=>managerRow(e.i)).join('');
    $('#manager-next').innerHTML=filtered.length>limit?'<button class="primary">Показать ещё</button>':'';
  };
  input.oninput=()=>update();
  $('#manager-next').onclick=()=>update(managerLimit+50);
  update(restore?.limit||50);
}
// Season records belong to the coach, including partial seasons at different clubs.
// A national assignment can overlap a club appointment in the same year.
function managerTotals(spells,awards){
  const club=t=>w.teams[t]&&!w.teams[t].national;
  let games=0,wins=0,losses=0;
  for(const [,t,n,v,l] of spells){
    if(!club(t)||![n,v,l].every(Number.isSafeInteger)||v<0||l<0||v+l>n)continue;
    games+=n;wins+=v;losses+=l;
  }
  const titles=new Set(awards.filter(r=>club(r[1])).map(([y,t,k])=>`${y}/${t}/${k}`)).size;
  return {games,wins,draws:games-wins-losses,losses,titles};
}
function managerHeader(label,who,nation,spells,awards){
  const {games,wins,draws,losses,titles}=managerTotals(spells,awards);
  const rate=games?(100*wins/games).toLocaleString('ru-RU',{maximumFractionDigits:1})+'%':'—';
  const totals=[['Игры',games],['Победы',wins],['Ничьи',draws],['Поражения',losses]];
  const trophyIcon='<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v5a6 6 0 0 1-12 0zM6 5H2v2a5 5 0 0 0 5 5m11-7h4v2a5 5 0 0 1-5 5M12 14v6m-5 1h10"/></svg>';
  return `<section class="hero player-head manager-head">${profileFlag(nation)}
    <div class="player-identity"><div class="eyebrow">${label}</div><h1>${esc(who)}</h1></div>
    <div class="manager-summary"><div class="manager-caption">За все клубы</div>
      <div class="manager-numbers">${totals.map(([title,value])=>`<div><strong>${value}</strong><span>${title}</span></div>`).join('')}</div>
      <div class="manager-bar" aria-hidden="true">${[wins,draws,losses].map(n=>`<i style="flex:${n}"></i>`).join('')}</div>
      <div class="manager-highlights"><span>Винрейт <b>${rate}</b></span><span>${trophyIcon} Титулы <b>${titles}</b></span></div>
    </div></section>`;
}
function manager(id){
  const m=w.managers?.[id];
  if(!m)return missingManagers();
  const [n,c,club,national,previous,spells,wins,mine]=m;
  const teams=[club,national].filter(t=>t>=0&&w.teams[t]);
  const rows=[...spells].sort((a,b)=>b[0]-a[0]).filter(r=>w.teams[r[1]]);
  const honours=wins.filter(r=>w.cups[r[2]]).sort((a,b)=>b[0]-a[0]);
  return managerHeader('Тренер · '+country(c),n,c,spells,wins)+
    heading('Сейчас')+group(teams.map(t=>clubRow(t)),'Без команды')+
    (mine?go('career','Моя карьера →','link'):'')+
    (previous>=0&&w.teams[previous]&&previous!==club?heading('Предыдущий клуб')+group([clubRow(previous)]):'')+
    heading('Сезоны')+group(rows.map(([y,t,num,v,l])=>seasonButton(`clubYear/${y}/${t}`,y,t,num,v,l,0)),'В игре пока нет записей о матчах.')+
    (honours.length?heading('Трофеи · '+honours.length)+group(honours.map(([y,t,key])=>row(cupPath(key,y),trophy(key),cup(key),`${y} · ${name(t)}`))):'');
}
function coachSeasons(){
  const seasons=new Map();
  for(const [y,t,n,v,l] of w.career){
    const key=y+'/'+t;
    const item=seasons.get(key)||{y,t,n:0,v:0,l:0};
    item.n+=n;item.v+=v;item.l+=l;
    seasons.set(key,item);
  }
  return [...seasons.values()].sort((a,b)=>b.y-a.y);
}
function coachTitles(y,t){return w.titles.filter(a=>a[5]&&a[0]===y&&a[1]===t)}
function seasonPanel({y,t,n,v,l},rows,openYears,coach){
  // One coach can have more than one appointment in the same season.
  const key=coach?`${y}-${t}`:String(y);
  const open=openYears.includes(key);
  const titles=coach?coachTitles(y,t):clubTitles(y,t);
  const label=seasonLabel(y,t,n,v,l,titles.length);
  const path=`${coach?'coachYear':'clubYear'}/${y}/${t}`;
  const details=rows.length?recordRows(rows):empty('Нет результатов по турнирам за этот сезон.');
  const partial=coach&&rows.length&&seasonTotals(rows).slice(0,3).some((value,i)=>value!==[n,v,l][i]);
  const note=partial?'<small>В строке сезона — твои матчи. Ниже — результаты команды за весь сезон.</small>':'';
  return `<div class="club-season">
    <button class="row season-button" data-season="${key}" aria-expanded="${open}" aria-controls="season-${key}">${label}<span class="season-chevron" aria-hidden="true"></span></button>
    <div class="season-panel" id="season-${key}"${open?'':' inert'}><div>
      <section class="club-focus">${heading('Сезон '+y,path,'Итоги →')}${coach?note:seasonCoaches(t,y)}${details}</section>
    </div></div>
  </div>`;
}
// The game's appointment log can restart when the coach changes clubs.
// Keep a single card per club. Only signed coaching records count as matches.
function coachClubs(){
  const clubs=new Map(),coach=w.managers?.find(m=>m[7]&&m[0]===w.coach);
  function add(t){
    if(!w.teams[t]||team(t).national)return;
    if(!clubs.has(t))clubs.set(t,{t,years:new Set(),games:0,wins:0,losses:0});
    return clubs.get(t);
  }
  add(w.mine);
  const previous=coach?.[4];
  if(previous>=0)add(previous);
  for(const {y,t,n,v,l} of coachSeasons()){
    const item=add(t);if(!item)continue;
    item.years.add(y);item.games+=n;item.wins+=v;item.losses+=l;
  }
  // Retain short appointments with no recorded games, including older saves.
  for(const scan of index){
    if(scan[1]!==current[1]||scan[0]>current[0]||scan[2]>w.year||scan[2]===w.year&&scan[3]>w.day)continue;
    const item=add(scan[5]);if(item)item.seen=Math.max(item.seen||0,scan[2]);
  }
  for(const [date,kind,club] of w.jobs||[]){
    if(![73,74].includes(kind))continue;
    const found=allTeams.filter(t=>team(t).name===club&&!team(t).national);
    if(found.length!==1)continue;
    const item=add(+found[0]);
    if(/^\d{2}\.\d{2}\.\d{4}$/.test(date)&&(!item.date||date.split('.').reverse().join('')>item.date.split('.').reverse().join('')))item.date=date;
  }
  const recent=a=>Math.max(a.seen||0,...a.years,+(a.date?.slice(-4)||0));
  const priority=a=>a.t===w.mine?2:a.t===previous?1:0;
  const rows=[...clubs.values()].sort((a,b)=>priority(b)-priority(a)||recent(b)-recent(a));
  return group(rows.map(({t,years,games,wins,losses,date,seen})=>{
    const active=t===w.mine,labels=[...years].sort((a,b)=>a-b);
    const yearsText=labels.length>1&&labels.at(-1)-labels[0]+1===labels.length?labels[0]+'–'+labels.at(-1):labels.join(', ');
    const status=active?'Сейчас':t===previous?'Предыдущий клуб':'Ранее';
    const when=active&&date?'с '+date:yearsText||date||seen||'';
    const totals=games?`<small>${matches(games)} · ${formText(wins,games-wins-losses,losses)}</small>`:'';
    return `<div class="row tenure${active?' active':''}">${badge(t,34)}<div class="grow"><span class="tenure-label">${status}${when?' · '+when:''}</span><b>${name(t)}</b>${totals}</div></div>`;
  }),'Клубы пока не указаны.');
}
function career(section,tab,openYears=[]){
  const me=w.managers?.find(m=>m[7]&&m[0]===w.coach);
  const head=managerHeader('Карьера тренера',w.coach,me?.[1],w.career,w.titles.filter(r=>r[5]));
  const links=tabs([['career/seasons','Сезоны'],['career/trophies','Трофеи']],'career/'+section);
  if(section==='seasons'){
    const buttons=coachSeasons().map(job=>seasonPanel(job,clubRecords(job.y,job.t),openYears,true));
    return head+links+heading('Сезоны','archive','Архив →')+group(buttons,'Игра пока не записала матчи тренера.');
  }
  if(section==='trophies')return head+links+trophyList();
  return head+links+heading('Клубы тренера')+coachClubs()+
    heading('Трансферы')+group([row('moves/'+w.mine,badge(w.mine),name(w.mine),'Пришли и ушли'),row('moves','','Все клубы','Трансферы за сезон')]);
}
function seasonLabel(y,t,n,v,l,won){
  return `<strong>${y}</strong>${badge(t,38)}<div class="grow"><b>${name(t)}</b><small>${n?`${matches(n)} · ${formText(v,n-v-l,l)}`:'Нет матчей в снимке'}</small></div>${won?`<span class="won">🏆 ${won}</span>`:''}`;
}
function seasonButton(path,y,t,n,v,l,won){
  return go(path,seasonLabel(y,t,n,v,l,won)+'<span>›</span>','row season-button');
}
function clubTitles(y,t){return w.titles.filter(a=>!a[5]&&a[0]===y&&a[1]===t)}
function matchTotals(t,games){const [n,v,,l]=record(t,games);return [n,v,l]}
function seasonTotals(rows){return rows.reduce((sum,r)=>sum.map((num,i)=>num+r[4+i]),[0,0,0,0,0])}
function clubRecords(y,t){
  const live=y===w.year;
  let rows=w.records.filter(r=>r[0]===y&&r[2]===t);
  const games=seasonGames(y).filter(g=>includesClub(g,t)&&played(g));
  if(live){
    const perCup=new Map();
    for(const g of games){
      const key=g[1];
      if(!perCup.has(key))perCup.set(key,[]);
      perCup.get(key).push(g);
    }
    rows=[...perCup].map(([key,gs])=>{
      const c=w.cups[key],[playedN,wins,draws,losses,gf,ga]=record(t,gs);
      const table=c?.table?.[t],rank=c?.order?.indexOf(t)??-1;
      if(c?.league&&table)return [y,key,t,...table,rank>=0?rank+1:null];
      return [y,key,t,null,playedN,wins,losses,gf,ga,null];
    });
  }
  return rows;
}
function clubYear(year,club){return seasonReport(+year,+club)}
function coachYear(year,club){
  const y=+year,t=+club,job=coachSeasons().find(j=>j.y===y&&j.t===t);
  if(!job)return empty('Нет записи тренера за этот сезон.');
  return seasonReport(y,t,job);
}
function seasonReport(y,t,job){
  const live=y===w.year,rows=clubRecords(y,t),totals=seasonTotals(rows);
  const games=seasonGames(y).filter(g=>includesClub(g,t)&&played(g));
  const [n,v,l]=job?[job.n,job.v,job.l]:rows.length?totals:matchTotals(t,games),d=n-v-l;
  const won=job?coachTitles(y,t):clubTitles(y,t);
  const names=job?esc(w.coach):seasonManagerNames(t,y);
  const complete=([count,wins,losses])=>count===n&&wins===v&&losses===l;
  const [ng,wg,,lg,fg,ag]=record(t,games);
  const goalsPair=rows.length&&complete(totals)?totals.slice(3):games.length&&complete([ng,wg,lg])?[fg,ag]:null;
  const rate=n?Math.round(100*v/n)+'%':'—';
  const statsByCup=rows.map(([yr,k,teamId,pts,num,win,loss,gf,ga,place])=>{
    const league=w.cups[k]?.league;
    const rank=resultLabel(y,k,teamId,place)+' · ';
    const points=league&&Number.isFinite(pts)?`${pts} очк. · `:'';
    return row(cupPath(k,y),league?tournamentBadge(k):trophy(k),cup(k),`${rank}${points}${matches(num)}<br>${formText(win,num-win-loss,loss)} · Голы ${gf}:${ga}`);
  });
  return `<section class="hero"><div class="flex">${badge(t,58)}<div class="grow"><div class="eyebrow">Сезон ${y}</div><h1>${name(t)}</h1><small>${names}</small></div></div>`+
    stats([[n,'Матчи'],[v,'Победы'],[d,'Ничьи'],[l,'Поражения']])+
    (n?`<div class="strip"><i style="flex:${v}"></i><i style="flex:${d}"></i><i style="flex:${l}"></i></div>`:'')+
    stats([[rate,'Победы'],...(goalsPair?[[goalsPair.join(':'),'Голы'],[goalsPair[0]-goalsPair[1],'Разница']]:[]),[won.length,'Трофеи']])+'</section>'+
    (live?`<small>На ${date(w.day,y)}</small>`:'')+
    heading('Трофеи сезона · '+won.length)+group(won.map(a=>row(cupPath(a[2],y),trophy(a[2],46),cup(a[2]),`${y} · ${name(t)}`)),'За этот сезон трофеев пока нет.')+
    heading('Статистика клуба по турнирам')+group(statsByCup,'В снимке нет статистики по турнирам.')+
    (!job?heading('Клуб')+group([clubRow(t)])+(games.length?`<details class="player-year"><summary>Сохранённые матчи · ${games.length}</summary>${showGames(games.reverse(),t)}</details>`:''):'')+
    (rows.length&&!complete(totals)?'<small>Итоги клуба в турнирах и статистика тренера охватывают разные наборы игр.</small>':'');
}
let removing=false;
function archiveEntry(button,id,scope){
  const label=scope==='slot'?'Удалить сейв из архива':'Удалить снимок';
  return `<div class="archive-entry">${button}<button class="remove" data-delete="${id}" data-scope="${scope}" aria-label="${label}">Удалить</button></div>`;
}
function archiveStatus(text,error=false){
  msg.hidden=false;msg.className=error?'error':'';msg.textContent=text;
}
function confirmRemoval(id,whole){
  if(busy||refreshing||pendingLive){archiveStatus('Сохранение обновляется. Откройте архив заново с главной.');return}
  const item=index.find(a=>a[0]===id);if(!item)return;
  const [,slot,y,d,coach,t,time]=item,items=index.filter(a=>a[1]===slot);
  const club=current[1]===slot&&w.teams[t]?name(t):'';
  const desc=whole?`Все снимки этого сейва: ${items.length}`:`${date(d,y)}${club?' · '+club:''}<br>Снимок №${id} · ${stamp(time)}`;
  const dialog=document.createElement('dialog');dialog.id='delete-dialog';
  dialog.innerHTML=`<h2>${whole?'Удалить сейв из архива?':'Удалить снимок?'}</h2><p>${esc(coach)} · ${esc(slot.split('/')[0])}</p><b>${desc}</b>
    <p>Удаление из CF Companion нельзя отменить. Сохранение в CyberFoot останется на месте.</p>
    <div><button autofocus>Отмена</button><button class="remove">${whole?'Удалить все ('+items.length+')':'Удалить'}</button></div>`;
  document.body.append(dialog);dialog.onclose=()=>dialog.remove();
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.querySelector('.remove').onclick=()=>{
    if(removing||busy||refreshing)return;
    dialog.close();removing=true;archiveStatus('Удаление из архива…');
    try{CF.removeArchive(id,slot,time,whole?items.length:0)}
    catch(e){window.archiveRemoved(id,whole,false)}
  };
  dialog.showModal();
}
window.archiveRemoved=async(id,whole,ok)=>{
  removing=false;
  busy=false;refreshing=false;
  if(!ok){archiveStatus('Не удалось удалить. Откройте архив заново и повторите попытку.',true);return}
  const slot=index.find(a=>a[0]===id)?.[1];
  const removedIds=new Set(index.filter(a=>whole?a[1]===slot:a[0]===id).map(a=>a[0]));
  forgetSnapshots(snapshotId=>removedIds.has(snapshotId));
  const remaining=index.filter(a=>whole?a[1]!==slot:a[0]!==id);
  const same=remaining.find(a=>a[1]===slot);
  const keep=remaining.find(a=>a[0]===current?.[0])||same||remaining[0];
  const inSlot=route.startsWith('slot/')&&same;
  const back=keep?[{id:keep[0],route:'home',y:0}]:[];
  if(inSlot)back.push({id:keep[0],route:'archive',y:0});
  const y=inSlot||route==='archive'?window.scrollY:0;
  pendingLive=false;msg.hidden=true;
  await load(keep?.[0],inSlot?'slot/'+same[0]:'archive',back,y);
  if(msg.hidden)archiveStatus(whole?'Сейв удалён из архива.':'Снимок удалён из архива.');
};
function archive(){
 const saves=new Map();
 for(const item of index){const slot=item[1];if(!saves.has(slot))saves.set(slot,[]);saves.get(slot).push(item)}
 const rows=[...saves.entries()].map(([slot,items])=>{
  const [id,,year,day,coach,,,,copy]=items[0],file=slot.split('/')[0],count=items.length;
  return archiveEntry(row('slot/'+id,'',`${esc(file)} · ${esc(coach)}`,`Снимков: ${count} · ${date(day,year)} · ${copy?'копия':'из игры'}`,`⌄ ${count}`),id,'slot');
 });
 return copyButton+'<h1>Архив сейвов</h1><p class="muted">Сейвы сгруппированы. Нажмите на строку со стрелкой, чтобы открыть снимки этого сейва.</p>'+group(rows,'Сохранений пока нет. Нажмите «Обновить сохранение».')+heading('Проверка выбранного снимка')+empty(`Строк таблиц сверено: ${w.checks}. ${recovered?`Восстановлено по календарю: ${recovered}. `:''}Расхождений: ${w.mismatch-recovered}. В таблицах показаны значения игры. Клубов: ${allTeams.filter(i=>!team(i).national).length}, сборных: ${allTeams.filter(i=>team(i).national).length}. Эмблемы: luukhopman / football-logos. Для остальных — инициалы.`)
}
function saveArchive(id){
 const selected=index.find(a=>a[0]===+id);if(!selected)return empty('Сейв отсутствует в архиве');
 const items=index.filter(a=>a[1]===selected[1]);
 return '<h1>'+esc(selected[4])+'</h1><p class="muted">'+esc(selected[1].split('/')[0])+' · '+items.length+' снимков. Выберите снимок, чтобы открыть его данные.</p>'+group(items.map(([snap,slot,y,d,c,t,time,n,copy])=>archiveEntry(row('snap/'+snap,'',`${date(d,y)} · ${esc(c)}`,`${stamp(time)} · ${matches(n)} · ${copy?'локальная копия':'из игры'}`,snap===current[0]?'✓':'›'),snap,'snapshot')),'В этом сейве пока нет снимков.')
}
let results,offset,draw;
function directory(p){
  return `<h1>${p?'Игроки':'Клубы и сборные'}</h1><p class="muted">${p?'Найдите футболиста по имени или названию клуба.':'Найдите клуб или сборную по названию или стране.'}</p>
    <div class="search-box"><input type="search" placeholder="${p?'Имя игрока или клуб':'Клуб или страна'}" id="search" aria-label="${p?'Поиск игрока или клуба':'Поиск клуба или страны'}" autocomplete="off"><button type="button" id="search-clear" aria-label="Очистить поиск" hidden>×</button></div>
    <small id="found" aria-live="polite"></small><div id="rows" class="group"></div><div id="extra"></div>`;
}
function search(page,limit=80){
  const input=$('#search'),q=searchKey(input?.value||''),people=page==='players',source=people?peopleSearch:teamSearch;
  results=(q?source.filter(([,key])=>key.includes(q)):source).map(([id])=>id);
  offset=0;draw=people?i=>person(i):clubRow;
  if($('#search-clear'))$('#search-clear').hidden=!q;
  $('#found').textContent=`Найдено: ${results.length}`;
  $('#rows').innerHTML=results.length?'':empty(people?'Игроки не найдены. Проверьте написание или очистите поиск.':'Клубы не найдены. Проверьте написание или очистите поиск.');
  $('#extra').innerHTML='';
  while(offset<limit&&offset<results.length)more();
}
function more(){
  if(!results.length)return;
  $('#rows').insertAdjacentHTML('beforeend',results.slice(offset,offset+80).map(draw).join(''));offset+=80;
  $('#extra').innerHTML=offset<results.length?go('more','Показать ещё','primary'):'';
}
const pages={champions,squad,finances,scorers,clubYear,managers,manager,teamManagers,home,match,career,coachYear,silverware,world:tournament,club,cup:competition,games,archive,slot:saveArchive,moves:transfers,clubs:()=>directory(false),players:()=>directory(true),
 seasons,season:seasonPage,player:profile};
load().then(window.refreshLive);
