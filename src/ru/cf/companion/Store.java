package ru.cf.companion;

import android.content.*;
import android.database.*;
import android.database.sqlite.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;
import org.json.*;

/** Immutable, content-addressed snapshots. A rescan only updates the last-checked timestamp. */
final class Store extends SQLiteOpenHelper {
    Store(Context ctx){super(ctx,"career.db",null,2);setWriteAheadLoggingEnabled(true);}
    public void onCreate(SQLiteDatabase db){
        db.execSQL("CREATE TABLE scans(id INTEGER PRIMARY KEY,slot TEXT, hash TEXT, coach TEXT,yr INTEGER,day INTEGER,club INTEGER,stamp INTEGER,checked INTEGER,played INTEGER,body BLOB, UNIQUE(slot,hash))");
        db.execSQL("CREATE TABLE moves(slot TEXT,scan INTEGER,player INTEGER,name TEXT,src INTEGER,dst INTEGER,yr INTEGER,day INTEGER,PRIMARY KEY(slot,scan,player))");
        db.execSQL("CREATE TABLE lineup(slot TEXT,player INTEGER,name TEXT,nation INTEGER,club INTEGER,PRIMARY KEY(slot,player))");
        db.execSQL("CREATE TABLE origins(id INTEGER PRIMARY KEY, copy INTEGER)");
        db.execSQL("CREATE INDEX by_slot ON scans(slot,yr,day)");
    }
    public void onUpgrade(SQLiteDatabase db,int old,int version){if(old<2){db.execSQL("CREATE TABLE origins(id INTEGER PRIMARY KEY, copy INTEGER)");db.execSQL("INSERT INTO origins SELECT id,1 FROM scans");}}
    long save(String filename,String hash,JSONObject w,boolean copy)throws Exception {
        int yr=w.getInt("year"),day=w.getInt("day");String coach=w.getString("coach");
        String slot=filename+"/"+coach+"/"+(yr-w.getInt("season"));long now=System.currentTimeMillis();
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(GZIPOutputStream zip=new GZIPOutputStream(bytes)){zip.write(w.toString().getBytes(StandardCharsets.UTF_8));}
        SQLiteDatabase db=getWritableDatabase();db.beginTransaction();
        try{
            try(Cursor cur=db.rawQuery("SELECT id FROM scans WHERE slot=? AND hash=?",new String[]{slot,hash})){
                if(cur.moveToFirst()){
                    long id=cur.getLong(0);db.execSQL("UPDATE scans SET checked=? WHERE id=?",new Object[]{now,id});db.execSQL("INSERT OR REPLACE INTO origins VALUES (?,?)",new Object[]{id,copy?1:0});db.setTransactionSuccessful();return id;
                }
            }
            boolean forward=true;
            try(Cursor c=db.rawQuery("SELECT yr,day,played FROM scans WHERE slot=? ORDER BY yr DESC,day DESC,played DESC LIMIT 1",new String[]{slot})){
                if(c.moveToFirst())forward=yr>c.getInt(0)||yr==c.getInt(0)&&day>=c.getInt(1)&&w.getInt("played")>=c.getInt(2);
            }
            ContentValues cv=new ContentValues();cv.put("slot",slot);cv.put("hash",hash);cv.put("coach",coach);cv.put("yr",yr);cv.put("day",day);cv.put("club",w.getInt("mine"));cv.put("stamp",now);cv.put("checked",now);cv.put("played",w.getInt("played"));cv.put("body",bytes.toByteArray());
            long id=db.insertOrThrow("scans",null,cv);
            if(forward){
                JSONObject people=w.getJSONObject("players");
                try(Cursor prev=db.rawQuery("SELECT player,name,nation,club FROM lineup WHERE slot=?",new String[]{slot})){
                    while(prev.moveToNext()){
                        JSONArray p=people.optJSONArray(prev.getString(0));
                        if(p==null||!prev.getString(1).equals(p.getString(0))||prev.getInt(2)!=p.getInt(4))continue;
                        int from=prev.getInt(3),to=p.getInt(1);
                        if(from>=0&&to>=0&&from!=to)db.execSQL("INSERT INTO moves VALUES (?,?,?,?,?,?,?,?)",new Object[]{slot,id,prev.getInt(0),p.getString(0),from,to,yr,day});
                    }
                }
                db.delete("lineup","slot=?",new String[]{slot});
                try(SQLiteStatement insert=db.compileStatement("INSERT INTO lineup VALUES (?,?,?,?,?)")){
                    insert.bindString(1,slot);
                    for(Iterator<String> it=people.keys();it.hasNext();){String k=it.next();JSONArray p=people.getJSONArray(k);
                        insert.bindLong(2,Integer.parseInt(k));insert.bindString(3,p.getString(0));insert.bindLong(4,p.getInt(4));insert.bindLong(5,p.getInt(1));insert.executeInsert();}
                }
            }
            db.execSQL("INSERT OR REPLACE INTO origins VALUES (?,?)",new Object[]{id,copy?1:0});db.setTransactionSuccessful();return id;
        }finally{db.endTransaction();}
    }
    String index()throws Exception {
        JSONArray a=new JSONArray();try(Cursor c=getReadableDatabase().rawQuery("SELECT id,slot,yr,day,coach,club,checked,played,(SELECT copy FROM origins WHERE id=scans.id) FROM scans ORDER BY checked DESC,id DESC",null)){
            while(c.moveToNext())a.put(World.row(c.getLong(0),c.getString(1),c.getInt(2),c.getInt(3),c.getString(4),c.getInt(5),c.getLong(6),c.getInt(7),c.getInt(8)));
        }return a.toString();
    }
    byte[] body(long id)throws Exception {
        SQLiteDatabase db=getReadableDatabase();ByteArrayOutputStream output=new ByteArrayOutputStream();String slot;
        try(Cursor c=db.rawQuery("SELECT slot,length(body) FROM scans WHERE id=?",new String[]{""+id})){
            if(!c.moveToFirst())throw new IOException("Нет снимка");slot=c.getString(0);
            int size=c.getInt(1);for(int pos=1;pos<=size;pos+=524288){
                try(Cursor chunk=db.rawQuery("SELECT substr(body,?,524288) FROM scans WHERE id=?",new String[]{""+pos,""+id})){chunk.moveToFirst();output.write(chunk.getBlob(0));}
            }
        }
        JSONArray moves=new JSONArray();try(Cursor c=db.rawQuery("SELECT player,name,src,dst,yr,day FROM moves WHERE slot=? AND scan<=? ORDER BY scan DESC",new String[]{slot,""+id})){
            while(c.moveToNext())moves.put(World.row(c.getInt(0),c.getString(1),c.getInt(2),c.getInt(3),c.getInt(4),c.getInt(5)));
        }
        ByteArrayOutputStream result=new ByteArrayOutputStream();result.write(("{\"moves\":"+moves+",\"world\":").getBytes(StandardCharsets.UTF_8));
        try(InputStream in=new GZIPInputStream(new ByteArrayInputStream(output.toByteArray()))){byte[] buf=new byte[32768];int n;while((n=in.read(buf))!=-1)result.write(buf,0,n);}result.write('}');return result.toByteArray();
    }
}
