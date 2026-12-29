package ru.cf.companion;

import java.io.*;
import java.lang.reflect.Field;
import java.util.*;
import org.json.*;

/** Cyberfoot.260630 field map, read-only. The objects are shared by reference, not a tree. */
final class World {
    interface Progress { void at(int n,String text); }
    final Map<Class<?>,Map<String,Field>> fields=new HashMap<>();
    final IdentityHashMap<Object,String> competitions=new IdentityHashMap<>();
    final JSONObject data=new JSONObject(),teams=new JSONObject(),players=new JSONObject(),cups=new JSONObject(),countries=new JSONObject();
    final JSONArray games=new JSONArray(),jobs=new JSONArray(),career=new JSONArray(),titles=new JSONArray();
    final JSONArray records=new JSONArray(),honours=new JSONArray(),pastGames=new JSONArray();
    final Set<String> fixtures=new HashSet<>();
    int season,year,played,checks,goals;
    Object get(Object o,String key)throws Exception {
        if(o==null)return null;
        Map<String,Field> map=fields.get(o.getClass());
        if(map==null){map=new HashMap<>();fields.put(o.getClass(),map);
            for(Class<?> c=o.getClass();c!=Object.class;c=c.getSuperclass())for(Field field:c.getDeclaredFields()){
                if((field.getModifiers()&136)==0 && !map.containsKey(field.getName())){field.setAccessible(true);map.put(field.getName(),field);}
            }
        }
        Field f=map.get(key);return f==null?null:f.get(o);
    }
    int num(Object o,String k)throws Exception {Object v=get(o,k);return v instanceof Number?((Number)v).intValue():-1;}
    String str(Object o,String k)throws Exception {Object v=get(o,k);return v instanceof String?((String)v).trim():"";}
    List<?> list(Object o,String k)throws Exception {Object v=get(o,k);return v instanceof List?(List<?>)v:Collections.emptyList();}
    String type(Object o){return o==null?"":o.getClass().getName();}
    static JSONArray row(Object...v){JSONArray a=new JSONArray();for(Object x:v)a.put(x);return a;}
    String competition(Object x)throws Exception {
        if(x==null)return "";
        if(competitions.containsKey(x))return competitions.get(x);
        String name=str(x,"a"),id=type(x)+":"+num(x,"l")+":"+num(x,"c");
        boolean league=type(x).equals("konrent.n") && type(get(x,"o")).equals("best.y");
        if(league){Object country=get(x,"o");int level=num(x,"N");String nation=str(country,"W");
            id="league:"+num(country,"L")+":"+level;
            name=nation+" · "+str(x,"l0");
            if(level==1){switch(nation){case "Англия":name="Премьер-лига · Англия";break;case "Италия":name="Серия А · Италия";break;case "Испания":name="Ла Лига · Испания";break;case "Германия":name="Бундеслига · Германия";break;case "Франция":name="Лига 1 · Франция";break;}}
        }
        if(name.isEmpty())name=str(x,"l0");if(name.isEmpty())name="Турнир №"+num(x,"l");
        competitions.put(x,id);
        JSONObject cup=new JSONObject().put("name",name).put("league",league);
        if(type(x).equals("best.y"))cup.put("country",num(x,"L"));
        cups.put(id,cup);
        for(Object b:list(x,"e"))if(type(b).equals("best.b")){
            honours.put(row(year-season+num(b,"a"),id,num(b,"b"),num(b,"c"),str(b,"d"),num(b,"e"),num(b,"f")));
        }
        if(type(x).equals("konrent.n")&&!league){
            Object parent=get(x,"o");
            if(parent!=null&&parent!=x)cup.put("parent",competition(parent));
            JSONArray groups=new JSONArray();
            for(Object group:list(x,"O")){
                JSONArray ids=new JSONArray();
                for(Object t:list(group,"a"))ids.put(num(t,"a"));
                if(ids.length()>0)groups.put(ids);
            }
            cup.put("groups",groups);
        }
        if(league){JSONArray order=new JSONArray();for(Object t:list(x,"P"))order.put(num(t,"a"));cup.put("order",order);}
        JSONArray scorers=new JSONArray();for(Object s:list(x,"f"))if(type(s).equals("components.m1") && num(s,"b")>0)scorers.put(row(num(get(s,"a"),"a"),num(s,"b")));
        cup.put("scorers",scorers);return id;
    }
    void trophies(Object owner,String key,int team)throws Exception {
        for(Object t:list(owner,key)){
            Object cup=get(t,"f");String id=competition(cup);
            titles.put(row(year-season+num(t,"a"),team<0?num(t,"d"):team,id,num(t,"b"),num(t,"c"),team<0));
        }
    }
    void team(Object t,boolean national)throws Exception {
        int id=num(t,"a");String key=""+id;
        if(teams.has(key))return;
        JSONArray members=new JSONArray();for(Object p:list(t,"L"))if(num(p,"a")>=0)members.put(num(p,"a"));
        // Youth squad (best.q). It is separate from the senior pool; a promoted
        // player loses this list entry, so companion keeps observations across scans.
        JSONArray youth=new JSONArray();
        for(Object q:list(t,"M"))if(type(q).equals("best.q")&&!str(q,"a").isEmpty())
            youth.put(row(str(q,"a"),num(q,"d"),num(q,"c"),num(q,"e"),num(q,"f")));
        JSONObject item=new JSONObject().put("name",str(t,"l0")).put("country",num(t,"g")).put("stadium",str(get(t,"X"),"a")).put("badge",str(t,"c")).put("color",str(t,"T")).put("members",members).put("youth",youth).put("national",national);
        teams.put(key,item);trophies(t,"k0",id);
        for(Object r:list(t,"W"))if(type(r).equals("best.e0")&&num(r,"a")<season&&get(r,"b")!=null){
            records.put(row(year-season+num(r,"a"),competition(get(r,"b")),id,
                num(r,"c"),num(r,"d"),num(r,"e"),num(r,"f"),num(r,"g"),num(r,"h"),num(r,"i")));
        }
    }
    void player(Object p)throws Exception {
        int id=num(p,"a");if(id<0)return;
        JSONArray history=new JSONArray(),ratings=new JSONArray();int apps=0,g=0;
        for(Object h:list(p,"f0")){
            int yr=year-season+num(h,"a");history.put(row(yr,num(h,"b"),num(h,"f"),num(h,"g"),num(h,"e"),num(h,"c"),num(h,"d"),num(h,"h")));
            if(yr==year){apps+=num(h,"f");g+=num(h,"g");}
        }
        for(Object e:list(p,"g0"))if(type(e).equals("components.s2"))ratings.put(row(num(e,"b"),get(e,"a")));
        players.put(""+id,row(str(p,"c"),num(p,"j"),num(p,"f"),num(p,"h"),num(p,"g"),num(p,"m"),apps,g,ratings,history));
    }
    final HashMap<String,int[]> totals=new HashMap<>();
    void result(int id,String cup,int gf,int ga){
        String key=id+"/"+cup;int[] a=totals.computeIfAbsent(key,z->new int[6]);
        a[0]+=gf>ga?3:gf==ga?1:0;a[1]++;if(gf>ga)a[2]++;if(gf<ga)a[3]++;a[4]+=gf;a[5]+=ga;
    }
    JSONArray score(Object m,int day,String cup,int h,int a,int x,int y)throws Exception {
        JSONArray line=row(day,cup,h,a,x,y);
        // Index 10 is reserved for the stage ID, including in older snapshots.
        if(x>=0){
            String[] fields={"Z","b0","c0","l0",null,"d0","e0","f0"};
            for(String k:fields){
                Object obj=k==null?null:get(m,k);
                line.put(obj instanceof int[] && ((int[])obj).length==2?new JSONArray(obj):JSONObject.NULL);
            }
        }
        return line;
    }
    // A completed Club World Cup can survive rollover outside the active calendar.
    // Require a dated competition record and a matching final before assigning a year.
    void retainedFinals(Object cup)throws Exception {
        if(!type(cup).equals("konrent.v")||!Boolean.TRUE.equals(get(cup,"j")))return;
        List<?> rounds=list(get(cup,"L"),"N");
        if(rounds.isEmpty())return;
        List<?> finals=list(rounds.get(rounds.size()-1),"i");
        if(finals.isEmpty())return;
        Object fin=finals.get(0);
        int h=num(get(fin,"e"),"a"),a=num(get(fin,"f"),"a");
        int last=0;
        for(Object b:list(cup,"e"))if(type(b).equals("best.b")&&num(b,"a")>last)last=num(b,"a");
        if(last!=season-1||last<=0)return;
        for(Object b:list(cup,"e"))if(num(b,"a")==last&&
            ((num(b,"b")==h&&num(b,"c")==a)||(num(b,"b")==a&&num(b,"c")==h))){
            Set<String> seen=new HashSet<>();
            for(String part:new String[]{"o","L"})for(Object round:list(get(cup,part),"N"))
                for(String leg:new String[]{"i","j"})for(Object m:list(round,leg)){
                    if(get(m,"c")!=cup||!Boolean.TRUE.equals(get(m,"a")))continue;
                    int day=num(m,"d"),home=num(get(m,"e"),"a"),away=num(get(m,"f"),"a");
                    if(day>=0&&home>=0&&away>=0&&seen.add(day+"/"+home+"/"+away))
                        pastGames.put(row(year-1,score(m,day,competition(cup),home,away,num(m,"g"),num(m,"h"))));
                }
            break;
        }
    }
    void match(Object m,int day)throws Exception {
        Object home=get(m,"e"),away=get(m,"f");if(home==null||away==null)return;
        team(home,true);team(away,true);
        int h=num(home,"a"),a=num(away,"a");String cup=competition(get(m,"c"));
        if(!fixtures.add(day+"/"+cup+"/"+h+"/"+a))return;
        boolean done=Boolean.TRUE.equals(get(m,"a"));int x=done?num(m,"g"):-1,y=done?num(m,"h"):-1;
        Object stage=get(m,"b");
        String table=type(stage).equals("konrent.n")?competition(stage):cup;
        if(done){if(x<0||y<0)throw new IOException("Некорректный счёт матча");played++;goals+=x+y;result(h,table,x,y);result(a,table,y,x);}
        JSONArray line=score(m,day,cup,h,a,x,y);
        if(!table.equals(cup))line.put(10,table);
        games.put(line);
    }
    JSONObject parse(Object root,Progress progress)throws Exception {
        Object meta=get(root,"a");season=num(root,"b");year=num(meta,"a");
        List<?> calendar=list(root,"P"),managers=list(root,"n"),clubs=list(root,"j"),squad=list(root,"h");
        if(calendar.isEmpty()||clubs.isEmpty()||squad.isEmpty()||managers.isEmpty()||year<1900)throw new IOException("Не найдены данные карьеры");
        Object coach=managers.get(0);for(Object c:managers)if(str(c,"a").equals(str(meta,"tc")))coach=c;
        data.put("year",year).put("season",season).put("day",num(root,"f")).put("coach",str(coach,"a")).put("mine",num(coach,"f"));
        // CyberFoot 260630: the managed club books purchases (g) and sales (d)
        // separately. Player values/asking prices are not transaction prices.
        for(Object club:clubs)if(num(club,"a")==num(coach,"f")){
            Object finance=get(club,"d0");
            if(type(finance).equals("best.n")&&get(finance,"g") instanceof Long&&get(finance,"d") instanceof Long)
                data.put("transferTotals",row(num(club,"a"),get(finance,"g"),get(finance,"d")));
            // ActivityFinancas: d0.J is cash, n.u / n.v are the seasonal sums.
            if(type(finance).equals("best.n")&&get(club,"n") instanceof Long){
                long income=0,expenses=0;
                boolean complete=true;
                for(String field:"b c d e f g h i j l".split(" ")){
                    Object amount=get(finance,field);
                    if(!(amount instanceof Number)){complete=false;break;}
                    if("bcde".contains(field))income+=((Number)amount).longValue();
                    else expenses+=((Number)amount).longValue();
                }
                if(complete)data.put("clubFinance",row(num(club,"a"),get(club,"n"),income,expenses));
            }
            break;
        }
        // The manager pool (m) includes unemployed coaches. n only lists human managers.
        // CyberFoot sets g0.m to the current season when converting a player to a coach.
        JSONArray coaches=new JSONArray();
        for(Object manager:list(root,"m")){
            int start=num(manager,"m");
            if(start<=1||start>season||Boolean.TRUE.equals(get(manager,"b")))continue;
            coaches.put(row(str(manager,"a"),num(manager,"j"),year-season+start,num(manager,"f")));
        }
        data.put("formerPlayers",coaches);
        for(Object country:list(root,"N"))countries.put(""+num(country,"L"),str(country,"W"));
        for(Object country:list(root,"M")){competition(country);for(Object league:list(country,"o"))competition(league);}
        for(String key:"X Y Z a0 b0 c0 d0 e0 f0 g0 h0 i0 j0 k0 t1 u1 v1 w1 x1 y1 z1".split(" ")){Object x=get(root,key);if(type(x).startsWith("konrent.")&&!str(x,"a").isEmpty()){competition(x);retainedFinals(x);}}
        for(Object h:list(coach,"n"))career.put(row(year-season+num(h,"a"),num(h,"b"),num(h,"c"),num(h,"d"),num(h,"e")));
        for(Object j:list(coach,"S"))jobs.put(row(str(j,"e"),num(j,"b"),str(j,"c"),str(j,"d")));
        trophies(coach,"R",-1);
        progress.at(40,"Клубы и составы");for(Object t:clubs)team(t,false);
        for(Object country:list(root,"N")){Object t=get(country,"Y");if(t!=null)team(t,true);}
        int i=0;for(Object p:squad){if(i++%2000==0)progress.at(45+25*i/squad.size(),"Игроки · "+i+" / "+squad.size());player(p);}
        // CyberFoot keeps active loans in j.S and removes the o2 entry on return.
        JSONObject loans=new JSONObject();
        for(Object loan:list(root,"S")){
            if(!type(loan).equals("components.o2"))continue;
            Object p=get(loan,"a");
            int id=num(p,"a"),owner=num(get(loan,"c"),"a"),borrower=num(p,"j");
            if(!Boolean.TRUE.equals(get(p,"j0"))||owner==borrower||!players.has(""+id))continue;
            if(teams.has(""+owner)&&teams.has(""+borrower))loans.put(""+id,owner);
        }
        data.put("loans",loans);
        progress.at(71,"Результаты и календарь");
        for(i=0;i<calendar.size();i++)for(Object m:list(calendar.get(i),"d"))match(m,i);
        progress.at(80,"Сверка с таблицами игры");int mismatch=0;
        for(Object t:clubs)for(Object record:list(t,"V")){
            String cup=competition(get(record,"a"));int[] actual=totals.get(num(t,"a")+"/"+cup);
            if(actual==null)actual=new int[6];int[] stored=new int[6];
            for(int j=0;j<6;j++)stored[j]=num(record,"cdefgh".substring(j,j+1));
            checks++;if(!Arrays.equals(stored,actual))mismatch++;
            JSONObject c=cups.getJSONObject(cup);if(!c.has("table"))c.put("table",new JSONObject());
            c.getJSONObject("table").put(""+num(t,"a"),new JSONArray(stored));
        }
        JSONArray pool=new JSONArray();
        for(Object manager:list(root,"m")){
            JSONArray spells=new JSONArray(),wins=new JSONArray();
            for(Object h:list(manager,"n")){
                spells.put(row(year-season+num(h,"a"),num(h,"b"),num(h,"c"),num(h,"d"),num(h,"e")));
            }
            for(Object award:list(manager,"R")){
                Object competition=get(award,"f");
                if(competition!=null)wins.put(row(year-season+num(award,"a"),num(award,"d"),competition(competition)));
            }
            // f and l are independent appointments: a club coach may also lead a national side.
            // g is the previous club. It does not tell us the reason for departure.
            pool.put(row(str(manager,"a"),num(manager,"j"),num(manager,"f"),num(get(manager,"l"),"a"),
                num(manager,"g"),spells,wins,manager==coach));
        }
        data.put("managers",pool);
        data.put("records",records).put("honours",honours).put("pastGames",pastGames);
        return data.put("teams",teams).put("players",players).put("cups",cups).put("countries",countries).put("games",games).put("career",career).put("jobs",jobs).put("titles",titles).put("checks",checks).put("mismatch",mismatch).put("played",played).put("goals",goals);
    }
}
