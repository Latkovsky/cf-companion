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
        cups.put(id,cup);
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
        JSONObject item=new JSONObject().put("name",str(t,"l0")).put("country",num(t,"g")).put("stadium",str(get(t,"X"),"a")).put("badge",str(t,"c")).put("color",str(t,"T")).put("members",members).put("national",national);
        teams.put(key,item);trophies(t,"k0",id);
    }
    void player(Object p)throws Exception {
        int id=num(p,"a");if(id<0)return;
        JSONArray history=new JSONArray(),ratings=new JSONArray();int apps=0,g=0;
        for(Object h:list(p,"f0")){
            int yr=year-season+num(h,"a");history.put(row(yr,num(h,"b"),num(h,"f"),num(h,"g"),num(h,"e"),num(h,"c"),num(h,"d")));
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
    void match(Object m,int day)throws Exception {
        Object home=get(m,"e"),away=get(m,"f");if(home==null||away==null)return;
        team(home,true);team(away,true);
        int h=num(home,"a"),a=num(away,"a");String cup=competition(get(m,"c"));
        if(!fixtures.add(day+"/"+cup+"/"+h+"/"+a))return;
        boolean done=Boolean.TRUE.equals(get(m,"a"));int x=done?num(m,"g"):-1,y=done?num(m,"h"):-1;
        if(done){if(x<0||y<0)throw new IOException("Некорректный счёт матча");played++;goals+=x+y;result(h,cup,x,y);result(a,cup,y,x);}
        JSONArray line=row(day,cup,h,a,x,y);
        if(done)for(String k:new String[]{"Z","b0","c0"}){Object obj=get(m,k);if(obj instanceof int[] && ((int[])obj).length==2)line.put(new JSONArray(obj));}
        games.put(line);
    }
    JSONObject parse(Object root,Progress progress)throws Exception {
        Object meta=get(root,"a");season=num(root,"b");year=num(meta,"a");
        List<?> calendar=list(root,"P"),managers=list(root,"n"),clubs=list(root,"j"),squad=list(root,"h");
        if(calendar.isEmpty()||clubs.isEmpty()||squad.isEmpty()||managers.isEmpty()||year<1900)throw new IOException("Не найдены данные карьеры");
        Object coach=managers.get(0);for(Object c:managers)if(str(c,"a").equals(str(meta,"tc")))coach=c;
        data.put("year",year).put("season",season).put("day",num(root,"f")).put("coach",str(coach,"a")).put("mine",num(coach,"f"));
        for(Object country:list(root,"N"))countries.put(""+num(country,"L"),str(country,"W"));
        for(Object country:list(root,"M")){competition(country);for(Object league:list(country,"o"))competition(league);}
        for(String key:"X Y Z a0 b0 c0 d0 e0 f0 g0 h0 i0 j0 k0 t1 u1 v1 w1 x1 y1 z1".split(" ")){Object x=get(root,key);if(type(x).startsWith("konrent.")&&!str(x,"a").isEmpty())competition(x);}
        for(Object h:list(coach,"n"))career.put(row(year-season+num(h,"a"),num(h,"b"),num(h,"c"),num(h,"d"),num(h,"e")));
        for(Object j:list(coach,"S"))jobs.put(row(str(j,"e"),num(j,"b"),str(j,"c"),str(j,"d")));
        trophies(coach,"R",-1);
        progress.at(40,"Клубы и составы");for(Object t:clubs)team(t,false);
        for(Object country:list(root,"N")){Object t=get(country,"Y");if(t!=null)team(t,true);}
        int i=0;for(Object p:squad){if(i++%2000==0)progress.at(45+25*i/squad.size(),"Игроки · "+i+" / "+squad.size());player(p);}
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
        return data.put("teams",teams).put("players",players).put("cups",cups).put("countries",countries).put("games",games).put("career",career).put("jobs",jobs).put("titles",titles).put("checks",checks).put("mismatch",mismatch).put("played",played).put("goals",goals);
    }
}
