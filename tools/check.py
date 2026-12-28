"""Regression checks for the 2026-01-25 slot; run after tools/parse.py."""
import json,collections
from pathlib import Path
w=json.loads(Path('build/parsed.json').read_text())
assert (w['year'],w['day'],w['mine'])==(2026,24,7)
assert w['teams']['7']['name']=='Manchester City'
assert len(w['teams'])==820 and len(w['players'])==16613
assert sum(not t['national'] for t in w['teams'].values())==788
assert all(str(w['players'][str(i)][1])==k for k,t in w['teams'].items() if not t['national'] for i in t['members'])
assert len(w['games'])==len({tuple(g[:4]) for g in w['games']})==6113
played=[g for g in w['games'] if g[4]>=0]
assert len(played)==315 and sum(g[4]+g[5] for g in played)==783
assert [(w['teams'][str(g[3])]['name'],g[4],g[5]) for g in played if g[2]==7]==[('Fulham',1,0),('Arsenal',1,0)]
assert sum(p[7] for p in w['players'].values())==sum(n for c in w['cups'].values() for i,n in c['scorers'])==776
assert next(p for p in w['players'].values() if p[0]=='Mateo Kovacic')[6:8]==[2,2]
assert w['checks']==310 and w['mismatch']==0
for k,t in w['cups'].items():
 for team,stored in t.get('table',{}).items():
  outcomes=[g[4:6] if g[2]==int(team) else [g[5],g[4]] for g in played if g[1]==k and int(team) in g[2:4]]
  wins=sum(a>b for a,b in outcomes);losses=sum(a<b for a,b in outcomes)
  assert stored==[2*wins+len(outcomes)-losses,len(outcomes),wins,losses,sum(a for a,b in outcomes),sum(b for a,b in outcomes)]
print('OK: all 310 league records, calendar, goals, squad membership, player totals')
