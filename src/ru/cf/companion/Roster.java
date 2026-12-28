package ru.cf.companion;

import android.database.sqlite.SQLiteDatabase;
import android.util.JsonReader;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.GZIPInputStream;
import org.json.*;

/** CyberFoot renumbers the player array after removals, even on the same day. */
final class Roster {
    private static final class Player {
        final String name;
        final int id,club,age,pos,nation;
        Player(int id,String name,int club,int age,int pos,int nation){
            this.id=id;this.name=name;this.club=club;this.age=age;this.pos=pos;this.nation=nation;
        }
    }
    // A null value means that more than one player has this identity.
    private final Map<String,Player> people=new LinkedHashMap<>();
    private void add(Player p){
        String key=p.nation+":"+p.age+":"+p.pos+":"+p.name;
        people.put(key,people.containsKey(key)?null:p);
    }
    static Roster from(JSONObject players)throws JSONException {
        Roster roster=new Roster();
        for(Iterator<String> it=players.keys();it.hasNext();){
            String id=it.next();JSONArray p=players.getJSONArray(id);
            roster.add(new Player(Integer.parseInt(id),p.getString(0),p.getInt(1),p.getInt(2),p.getInt(3),p.getInt(4)));
        }
        return roster;
    }
    // Stream just the identity and club fields; a full world can exceed a CursorWindow.
    static Roster read(byte[] bytes)throws IOException {
        Roster roster=new Roster();
        try(JsonReader in=new JsonReader(new InputStreamReader(new GZIPInputStream(new ByteArrayInputStream(bytes)),StandardCharsets.UTF_8))){
            in.beginObject();
            while(in.hasNext()){
                if(!in.nextName().equals("players")){in.skipValue();continue;}
                in.beginObject();
                while(in.hasNext()){
                    int id=Integer.parseInt(in.nextName());
                    in.beginArray();
                    roster.add(new Player(id,in.nextString(),in.nextInt(),in.nextInt(),in.nextInt(),in.nextInt()));
                    while(in.hasNext())in.skipValue();
                    in.endArray();
                }
                in.endObject();
                return roster;
            }
            throw new IOException("В снимке нет игроков");
        }
    }
    void compare(SQLiteDatabase db,String slot,long previous,long scan,int year,int day,Roster now){
        if(now.people.isEmpty())return;
        for(Map.Entry<String,Player> entry:people.entrySet()){
            Player a=entry.getValue(),b=now.people.get(entry.getKey());
            if(a==null||a.club<0||a.name.isEmpty())continue;
            if(b==null){
                if(now.people.containsKey(entry.getKey()))continue;
                // No destination is known. Link to the last observation, never the reused ID.
                db.execSQL("INSERT INTO moves VALUES (?,?,?,?,?,NULL,?,?,?,?,?,?)",new Object[]{slot,scan,a.id,a.name,a.club,year,day,a.nation,a.age,a.pos,previous});
            }else if(b.club>=0&&a.club!=b.club){
                db.execSQL("INSERT INTO moves VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",new Object[]{slot,scan,b.id,b.name,a.club,b.club,year,day,b.nation,b.age,b.pos,0});
            }
        }
    }
}
