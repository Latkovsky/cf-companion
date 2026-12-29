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
    Store(Context ctx){super(ctx,"career.db",null,9);setWriteAheadLoggingEnabled(true);}
    private static Set<String> knownChunks;
    private static final Map<Long,byte[]> bodyCache=Collections.synchronizedMap(
        new LinkedHashMap<Long,byte[]>(4,0.75f,true){protected boolean removeEldestEntry(Map.Entry<Long,byte[]> e){return size()>3;}});
    private static final String[] GROUPS={"players","teams","cups"};
    private static final String[] TAGS={"p","t","c","r","g"};
    private static final int[] GROUP_SIZES={64,64,8};
    private static final String[] ARRAYS={"records","games"};
    private static final int ARRAY_SIZE=256,KEYFRAME_EVERY=40;
    private static void createChunks(SQLiteDatabase db){
        db.execSQL("CREATE TABLE IF NOT EXISTS chunks(hash TEXT PRIMARY KEY, part BLOB NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS scan_manifest(scan INTEGER PRIMARY KEY, data TEXT NOT NULL)");
    }
    // Canonical JSON makes identical chunk content produce the same SHA-256 regardless of map order.
    private static void canon(Object o,StringBuilder sb)throws JSONException {
        if(o==null||o==JSONObject.NULL){sb.append("null");return;}
        if(o instanceof JSONObject){
            JSONObject j=(JSONObject)o;List<String> keys=new ArrayList<>();
            for(Iterator<String> it=j.keys();it.hasNext();)keys.add(it.next());
            Collections.sort(keys);sb.append('{');
            for(int i=0;i<keys.size();i++){
                if(i>0)sb.append(',');canon(keys.get(i),sb);sb.append(':');canon(j.opt(keys.get(i)),sb);
            }
            sb.append('}');return;
        }
        if(o instanceof JSONArray){
            JSONArray a=(JSONArray)o;sb.append('[');
            for(int i=0;i<a.length();i++){if(i>0)sb.append(',');canon(a.opt(i),sb);}
            sb.append(']');return;
        }
        if(o instanceof String){sb.append(JSONObject.quote((String)o));return;}
        sb.append(o instanceof Number||o instanceof Boolean?o.toString():JSONObject.quote(o.toString()));
    }
    private static String canon(Object o)throws JSONException {StringBuilder sb=new StringBuilder();canon(o,sb);return sb.toString();}
    private static byte[] gzip(String text)throws IOException {
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        try(GZIPOutputStream zip=new GZIPOutputStream(out)){zip.write(text.getBytes(StandardCharsets.UTF_8));}
        return out.toByteArray();
    }
    private static String gunzip(byte[] data)throws IOException {
        try(GZIPInputStream in=new GZIPInputStream(new ByteArrayInputStream(data));ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[32768];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);
            return new String(out.toByteArray(),StandardCharsets.UTF_8);
        }
    }
    private static String putChunk(SQLiteDatabase db,String text)throws Exception {
        byte[] raw=text.getBytes(StandardCharsets.UTF_8);String hash=Source.hash(raw);
        if(knownChunks!=null){if(knownChunks.contains(hash))return hash;}
        else try(Cursor c=db.rawQuery("SELECT 1 FROM chunks WHERE hash=?",new String[]{hash})){if(c.moveToFirst())return hash;}
        ContentValues cv=new ContentValues();cv.put("hash",hash);cv.put("part",gzip(text));
        db.insertOrThrow("chunks",null,cv);
        if(knownChunks!=null)knownChunks.add(hash);
        return hash;
    }
    private static String readChunk(SQLiteDatabase db,String hash)throws Exception {
        try(Cursor c=db.rawQuery("SELECT part FROM chunks WHERE hash=?",new String[]{hash})){
            if(!c.moveToFirst())throw new IOException("Отсутствует фрагмент "+hash);
            String text=gunzip(c.getBlob(0));
            if(!Source.hash(text.getBytes(StandardCharsets.UTF_8)).equals(hash))throw new IOException("Повреждён фрагмент "+hash);
            return text;
        }
    }
    // Split a world into canonical, content-addressed fragments. Nothing is discarded:
    // concatenating the fragments rebuilds every key and every array element exactly.
    private static JSONObject manifest(SQLiteDatabase db,JSONObject world)throws Exception {
        JSONObject man=new JSONObject(),meta=new JSONObject();
        Set<String> split=new HashSet<>(Arrays.asList(GROUPS));split.addAll(Arrays.asList(ARRAYS));
        for(Iterator<String> it=world.keys();it.hasNext();){
            String key=it.next();if(!split.contains(key))meta.put(key,world.opt(key));
        }
        man.put("m",putChunk(db,canon(meta)));
        for(int g=0;g<GROUPS.length;g++){
            JSONObject obj=world.optJSONObject(GROUPS[g]);JSONArray hashes=new JSONArray();
            if(obj!=null){
                List<String> keys=new ArrayList<>();
                for(Iterator<String> it=obj.keys();it.hasNext();)keys.add(it.next());
                Collections.sort(keys);
                for(int i=0;i<keys.size();i+=GROUP_SIZES[g]){
                    JSONObject part=new JSONObject();
                    for(int j=i;j<Math.min(i+GROUP_SIZES[g],keys.size());j++){String key=keys.get(j);part.put(key,obj.opt(key));}
                    hashes.put(putChunk(db,canon(part)));
                }
            }
            man.put(TAGS[g],hashes);
        }
        for(int a=0;a<ARRAYS.length;a++){
            JSONArray arr=world.optJSONArray(ARRAYS[a]),hashes=new JSONArray();
            if(arr!=null)for(int i=0;i<arr.length();i+=ARRAY_SIZE){
                JSONArray part=new JSONArray();
                for(int j=i;j<Math.min(i+ARRAY_SIZE,arr.length());j++)part.put(arr.opt(j));
                hashes.put(putChunk(db,canon(part)));
            }
            man.put(TAGS[GROUPS.length+a],hashes);
        }
        return man;
    }
    private static byte[] reconstruct(SQLiteDatabase db,String manifestText)throws Exception {
        JSONObject man=new JSONObject(manifestText);
        JSONObject world=new JSONObject(readChunk(db,man.getString("m")));
        for(int g=0;g<GROUPS.length;g++){
            JSONObject obj=new JSONObject();JSONArray hashes=man.optJSONArray(TAGS[g]);
            if(hashes!=null)for(int i=0;i<hashes.length();i++){
                JSONObject part=new JSONObject(readChunk(db,hashes.getString(i)));
                for(Iterator<String> it=part.keys();it.hasNext();){String key=it.next();obj.put(key,part.opt(key));}
            }
            world.put(GROUPS[g],obj);
        }
        for(int a=0;a<ARRAYS.length;a++){
            JSONArray arr=new JSONArray(),hashes=man.optJSONArray(TAGS[GROUPS.length+a]);
            if(hashes!=null)for(int i=0;i<hashes.length();i++){
                JSONArray part=new JSONArray(readChunk(db,hashes.getString(i)));
                for(int j=0;j<part.length();j++)arr.put(part.opt(j));
            }
            world.put(ARRAYS[a],arr);
        }
        return gzip(world.toString());
    }
    // Upgrade verifies every retained snapshot against its original body before committing.
    private static void migrateChunks(SQLiteDatabase db)throws Exception {
        knownChunks=new HashSet<>();
        try(Cursor c=db.rawQuery("SELECT hash FROM chunks",null)){while(c.moveToNext())knownChunks.add(c.getString(0));}
        try(Cursor c=db.rawQuery("SELECT id,body FROM scans ORDER BY id",null)){
            while(c.moveToNext()){
                long id=c.getLong(0);byte[] legacy=c.getBlob(1);
                if(legacy==null)throw new IllegalStateException("Снимок "+id+" не содержит данных");
                JSONObject original=new JSONObject(gunzip(legacy));
                String expected=canon(original);
                String text=manifest(db,original).toString();
                String actual=canon(new JSONObject(gunzip(reconstruct(db,text))));
                if(!expected.equals(actual))throw new IllegalStateException("Сверка снимка "+id+" не прошла");
                db.execSQL("INSERT OR REPLACE INTO scan_manifest VALUES (?,?)",new Object[]{id,text});
            }
        }
    }
    private static void addHistory(SQLiteDatabase db){
        // Reparsed snapshots are overlays. The original JSON and scan IDs stay immutable.
        db.execSQL("CREATE TABLE enriched(id INTEGER PRIMARY KEY, body BLOB NOT NULL)");
    }
    private void createMoves(SQLiteDatabase db){
        db.execSQL("CREATE TABLE moves(slot TEXT,scan INTEGER,player INTEGER,name TEXT,src INTEGER,dst INTEGER,yr INTEGER,day INTEGER,nation INTEGER,age INTEGER,pos INTEGER,previous INTEGER,PRIMARY KEY(slot,scan,player,previous))");
        db.execSQL("CREATE INDEX moves_by_scan ON moves(slot,scan)");
    }
    private void createFinances(SQLiteDatabase db){
        db.execSQL("CREATE TABLE transfer_totals(scan INTEGER PRIMARY KEY,club INTEGER,spent INTEGER,sold INTEGER,squad TEXT)");
    }
    // Re-reading the original file can add an observation to an old archive.
    // Keep a small roster for reconciliation across gaps in financial coverage.
    static void finances(SQLiteDatabase db,long scan,JSONObject world)throws JSONException {
        JSONArray totals=world.optJSONArray("transferTotals");
        if(totals==null||totals.length()!=3)return;
        int club=totals.getInt(0);
        if(club<0||club!=world.getInt("mine")||totals.getLong(1)<0||totals.getLong(2)<0)return;
        JSONObject players=world.getJSONObject("players");
        JSONArray squad=new JSONArray();
        for(Iterator<String> it=players.keys();it.hasNext();){
            JSONArray p=players.getJSONArray(it.next());
            if(p.getInt(1)==club)squad.put(World.row(p.getString(0),p.getInt(4),p.getInt(2),p.getInt(3)));
        }
        db.execSQL("INSERT OR REPLACE INTO transfer_totals VALUES (?,?,?,?,?)",new Object[]{scan,club,totals.getLong(1),totals.getLong(2),squad.toString()});
    }
    private void createLoans(SQLiteDatabase db){
        db.execSQL("CREATE TABLE loan_snapshots(scan INTEGER PRIMARY KEY,entries TEXT NOT NULL)");
    }
    // Store the parent club with the same identity used for roster matching.
    // Empty arrays distinguish known returns from old scans without this field.
    static void loans(SQLiteDatabase db,long scan,JSONObject world)throws JSONException {
        JSONObject loans=world.optJSONObject("loans");
        if(loans==null)return;
        JSONArray entries=new JSONArray();
        for(Iterator<String> it=loans.keys();it.hasNext();){
            String id=it.next();JSONArray p=world.getJSONObject("players").getJSONArray(id);
            entries.put(World.row(p.getString(0),p.getInt(4),p.getInt(2),p.getInt(3),p.getInt(1),loans.getInt(id)));
        }
        db.execSQL("INSERT OR REPLACE INTO loan_snapshots VALUES (?,?)",new Object[]{scan,entries.toString()});
    }
    private void createRemoved(SQLiteDatabase db){
        db.execSQL("CREATE TABLE removed_hashes(hash TEXT PRIMARY KEY)");
    }
    private void createYouth(SQLiteDatabase db){
        db.execSQL("CREATE TABLE IF NOT EXISTS youth_snapshots(scan INTEGER PRIMARY KEY,entries TEXT NOT NULL)");
    }
    // Keep compact academy observations from each parse. Senior player records
    // contain no academy id, so only earlier snapshots can confirm the origin.
    static void youth(SQLiteDatabase db,long scan,JSONObject world)throws JSONException {
        JSONObject teams=world.optJSONObject("teams");
        if(teams==null)return;
        boolean observed=false;JSONArray entries=new JSONArray();
        for(Iterator<String> it=teams.keys();it.hasNext();){
            String club=it.next();JSONArray y=teams.getJSONObject(club).optJSONArray("youth");
            if(y==null)continue;observed=true;
            for(int i=0;i<y.length();i++){
                JSONArray q=y.getJSONArray(i);
                entries.put(World.row(club,q.getString(0),q.getInt(1),q.getInt(2),q.getInt(3),q.getInt(4)));
            }
        }
        if(observed)db.execSQL("INSERT OR REPLACE INTO youth_snapshots VALUES (?,?)",new Object[]{scan,entries.toString()});
    }
    public void onCreate(SQLiteDatabase db){
        createRemoved(db);
        createLoans(db);
        createFinances(db);
        db.execSQL("CREATE TABLE scans(id INTEGER PRIMARY KEY,slot TEXT, hash TEXT, coach TEXT,yr INTEGER,day INTEGER,club INTEGER,stamp INTEGER,checked INTEGER,played INTEGER,body BLOB, UNIQUE(slot,hash))");
        createMoves(db);
        db.execSQL("CREATE TABLE origins(id INTEGER PRIMARY KEY, copy INTEGER)");
        db.execSQL("CREATE INDEX by_slot ON scans(slot,yr,day)");
        addHistory(db);
        createChunks(db);
        createYouth(db);
    }
    public void onUpgrade(SQLiteDatabase db,int old,int version){
        if(old<7)createRemoved(db);
        if(old<6)createLoans(db);
        if(old<5)createFinances(db);
        if(old<2){db.execSQL("CREATE TABLE origins(id INTEGER PRIMARY KEY, copy INTEGER)");db.execSQL("INSERT INTO origins SELECT id,1 FROM scans");}
        if(old<3)addHistory(db);
        if(old<8){createChunks(db);try{migrateChunks(db);}catch(Exception e){throw new IllegalStateException("Не удалось перенести архив без потерь",e);}}
        if(old<9)createYouth(db);
        if(old<4){
            // Only the derived index changes. Retain the old tables for audit.
            db.execSQL("ALTER TABLE moves RENAME TO moves_v3");
            db.execSQL("ALTER TABLE lineup RENAME TO lineup_v3");
            db.execSQL("DROP INDEX IF EXISTS moves_by_scan");
            createMoves(db);
            try(Cursor c=db.rawQuery("SELECT slot,id,yr,day,played FROM scans ORDER BY slot,id",null)){
                String slot=null;
                int year=0,day=0,played=0;
                long last=0;
                Roster before=null;
                while(c.moveToNext()){
                    String key=c.getString(0);
                    long id=c.getLong(1);
                    int y=c.getInt(2),d=c.getInt(3),n=c.getInt(4);
                    if(key.equals(slot)&&!forward(y,d,n,year,day,played))continue;
                    Roster now=Roster.read(compressed(db,id));
                    if(key.equals(slot)&&year==y)before.compare(db,key,last,id,y,d,now);
                    before=now;slot=key;last=id;year=y;day=d;played=n;
                }
            }catch(IOException ex){throw new IllegalStateException("Не удалось сверить составы",ex);}
        }
    }
    private static boolean forward(int y,int d,int n,int year,int day,int played){
        return y>year||y==year&&(d>day||d==day&&n>=played);
    }
    long save(String filename,String hash,JSONObject w,boolean copy)throws Exception {
        int yr=w.getInt("year"),day=w.getInt("day");String coach=w.getString("coach");
        String slot=filename+"/"+coach+"/"+(yr-w.getInt("season"));long now=System.currentTimeMillis();
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(GZIPOutputStream zip=new GZIPOutputStream(bytes)){zip.write(w.toString().getBytes(StandardCharsets.UTF_8));}
        SQLiteDatabase db=getWritableDatabase();bodyCache.clear();knownChunks=new HashSet<>();
        try(Cursor c=db.rawQuery("SELECT hash FROM chunks",null)){while(c.moveToNext())knownChunks.add(c.getString(0));}
        db.beginTransaction();
        try{
            db.delete("removed_hashes","hash=?",new String[]{hash});
            try(Cursor cur=db.rawQuery("SELECT id FROM scans WHERE slot=? AND hash=?",new String[]{slot,hash})){
                if(cur.moveToFirst()){
                    long id=cur.getLong(0);
                    finances(db,id,w);loans(db,id,w);youth(db,id,w);
                    db.execSQL("INSERT OR REPLACE INTO enriched VALUES (?,?)",new Object[]{id,bytes.toByteArray()});
                    db.execSQL("UPDATE scans SET checked=? WHERE id=?",new Object[]{now,id});db.execSQL("INSERT OR REPLACE INTO origins VALUES (?,?)",new Object[]{id,copy?1:0});db.setTransactionSuccessful();return id;
                }
            }
            long previous=0;int count=0;
            try(Cursor c=db.rawQuery("SELECT id,yr,day,played FROM scans WHERE slot=? ORDER BY yr DESC,day DESC,played DESC,id DESC LIMIT 1",new String[]{slot})){
                if(c.moveToFirst()&&yr==c.getInt(1)&&forward(yr,day,w.getInt("played"),c.getInt(1),c.getInt(2),c.getInt(3)))previous=c.getLong(0);
            }
            try(Cursor c=db.rawQuery("SELECT count(*) FROM scans WHERE slot=?",new String[]{slot})){if(c.moveToFirst())count=c.getInt(0);}
            String text=manifest(db,w).toString();
            ContentValues cv=new ContentValues();cv.put("slot",slot);cv.put("hash",hash);cv.put("coach",coach);cv.put("yr",yr);cv.put("day",day);cv.put("club",w.getInt("mine"));cv.put("stamp",now);cv.put("checked",now);cv.put("played",w.getInt("played"));
            if(count%KEYFRAME_EVERY==0)cv.put("body",bytes.toByteArray()); // Independent keyframe for disaster recovery.
            long id=db.insertOrThrow("scans",null,cv);
            db.execSQL("INSERT INTO scan_manifest VALUES (?,?)",new Object[]{id,text});
            finances(db,id,w);loans(db,id,w);youth(db,id,w);
            if(previous!=0){
                Roster before=Roster.read(compressed(db,previous));
                before.compare(db,slot,previous,id,yr,day,Roster.from(w.getJSONObject("players")));
            }
            db.execSQL("INSERT OR REPLACE INTO origins VALUES (?,?)",new Object[]{id,copy?1:0});db.setTransactionSuccessful();return id;
        }finally{db.endTransaction();bodyCache.clear();}
    }
    boolean removed(String hash){
        try(Cursor c=getReadableDatabase().rawQuery("SELECT 1 FROM removed_hashes WHERE hash=?",new String[]{hash})){
            return c.moveToFirst();
        }
    }
    // A scan compares against the furthest earlier observation in its season.
    // Rebuild only comparisons whose predecessor changes, including when a save
    // was loaded out of chronological order. Never rewrite retained worlds.
    private void reconnect(SQLiteDatabase db,String slot,int year,long removed)throws IOException {
        long oldPrev=0,newPrev=0;
        int oldDay=-1,oldPlayed=-1,newDay=-1,newPlayed=-1;
        String[] args={slot,String.valueOf(year)};
        try(Cursor c=db.rawQuery("SELECT id,day,played FROM scans WHERE slot=? AND yr=? ORDER BY id",args)){
            while(c.moveToNext()){
                long id=c.getLong(0);int day=c.getInt(1),played=c.getInt(2);
                long oldSource=0,newSource=0;
                if(day>oldDay||day==oldDay&&played>=oldPlayed){
                    oldSource=oldPrev;oldPrev=id;oldDay=day;oldPlayed=played;
                }
                if(id==removed)continue;
                if(day>newDay||day==newDay&&played>=newPlayed){
                    newSource=newPrev;newPrev=id;newDay=day;newPlayed=played;
                }
                if(oldSource!=newSource){
                    db.delete("moves","scan=?",new String[]{String.valueOf(id)});
                    if(newSource!=0){
                        Roster from=Roster.read(compressed(db,newSource));
                        from.compare(db,slot,newSource,id,year,day,Roster.read(compressed(db,id)));
                    }
                }
                if(id>removed&&oldPrev==newPrev)break;
            }
        }
    }
    // expectedCount == 0 selects one snapshot, otherwise the whole confirmed slot.
    void removeArchive(long id,String slot,long checked,int expectedCount)throws IOException {
        if(id<=0||slot==null||expectedCount<0)throw new IOException("Некорректный снимок");
        SQLiteDatabase db=getWritableDatabase();bodyCache.clear();knownChunks=new HashSet<>();
        try(Cursor c=db.rawQuery("SELECT hash FROM chunks",null)){while(c.moveToNext())knownChunks.add(c.getString(0));}
        db.beginTransaction();
        try{
            int year;
            try(Cursor c=db.rawQuery("SELECT yr FROM scans WHERE id=? AND slot=? AND checked=?",
                    new String[]{String.valueOf(id),slot,String.valueOf(checked)})){
                if(!c.moveToFirst())throw new IOException("Архив изменился");
                year=c.getInt(0);
            }
            boolean whole=expectedCount>0;
            String where=whole?"slot=?":"id=?";
            String[] args={whole?slot:String.valueOf(id)};
            if(!whole)reconnect(db,slot,year,id);
            // Keep only the digest so auto-refresh cannot silently recreate a deleted snapshot.
            db.execSQL("INSERT OR IGNORE INTO removed_hashes SELECT hash FROM scans WHERE "+where,args);
            String ids=" IN (SELECT id FROM scans WHERE "+where+")";
            db.delete("moves",whole?"slot=?":"scan=? OR previous=?",whole?args:new String[]{args[0],args[0]});
            db.delete("origins","id"+ids,args);
            db.delete("enriched","id"+ids,args);
            db.delete("transfer_totals","scan"+ids,args);
            db.delete("loan_snapshots","scan"+ids,args);
            db.delete("youth_snapshots","scan"+ids,args);
            db.delete("scan_manifest","scan"+ids,args);
            if(db.delete("scans",where,args)!=(whole?expectedCount:1))throw new IOException("Архив изменился");
            try{collectChunks(db);}catch(Exception e){throw new IOException("Не удалось очистить неиспользуемые фрагменты",e);}
            db.setTransactionSuccessful();
        }finally{db.endTransaction();bodyCache.clear();}
    }
    private static void collectChunks(SQLiteDatabase db)throws JSONException {
        Set<String> used=new HashSet<>();
        try(Cursor c=db.rawQuery("SELECT data FROM scan_manifest",null)){
            while(c.moveToNext()){
                JSONObject man=new JSONObject(c.getString(0));used.add(man.getString("m"));
                for(String tag:new String[]{"p","t","c","r","g"}){
                    JSONArray a=man.optJSONArray(tag);
                    if(a!=null)for(int i=0;i<a.length();i++)used.add(a.getString(i));
                }
            }
        }
        List<String> stale=new ArrayList<>();
        try(Cursor c=db.rawQuery("SELECT hash FROM chunks",null)){
            while(c.moveToNext()){String h=c.getString(0);if(!used.contains(h))stale.add(h);}
        }
        for(String h:stale)db.delete("chunks","hash=?",new String[]{h});
        knownChunks=null;
    }
    String index()throws Exception {
        JSONArray a=new JSONArray();try(Cursor c=getReadableDatabase().rawQuery("SELECT id,slot,yr,day,coach,club,checked,played,(SELECT copy FROM origins WHERE id=scans.id) FROM scans ORDER BY checked DESC,id DESC",null)){
            while(c.moveToNext())a.put(World.row(c.getLong(0),c.getString(1),c.getInt(2),c.getInt(3),c.getString(4),c.getInt(5),c.getLong(6),c.getInt(7),c.getInt(8)));
        }return a.toString();
    }
    private byte[] compressed(SQLiteDatabase db,long id)throws IOException {
        byte[] hit=bodyCache.get(id);if(hit!=null)return hit;
        byte[] packed=null;
        try(Cursor c=db.rawQuery("SELECT body FROM enriched WHERE id=?",new String[]{""+id})){
            if(c.moveToFirst())packed=c.getBlob(0);
        }
        if(packed==null)try(Cursor c=db.rawQuery("SELECT data FROM scan_manifest WHERE scan=?",new String[]{""+id})){
            if(c.moveToFirst())try{packed=reconstruct(db,c.getString(0));}
            catch(Exception e){throw new IOException("Не удалось восстановить снимок "+id,e);}
        }
        if(packed==null){
            ByteArrayOutputStream output=new ByteArrayOutputStream();
            String source=" FROM scans s WHERE s.id=?";
            try(Cursor c=db.rawQuery("SELECT length(s.body)"+source,new String[]{""+id})){
                if(!c.moveToFirst()||c.isNull(0))throw new IOException("Нет снимка");
                int size=c.getInt(0);for(int pos=1;pos<=size;pos+=524288){
                    try(Cursor chunk=db.rawQuery("SELECT substr(s.body,?,524288)"+source,new String[]{""+pos,""+id})){chunk.moveToFirst();output.write(chunk.getBlob(0));}
                }
            }
            packed=output.toByteArray();
        }
        bodyCache.put(id,packed);return packed;
    }
    byte[] body(long id)throws Exception {
        SQLiteDatabase db=getReadableDatabase();
        byte[] bytes=compressed(db,id);
        JSONArray moves=new JSONArray(),missing=new JSONArray();
        String sql="SELECT m.player,m.name,m.src,m.dst,m.yr,m.day,m.nation,m.age,m.pos,m.previous,m.scan FROM moves m JOIN scans s ON s.id=? AND s.slot=m.slot WHERE (m.yr<s.yr AND m.dst IS NULL) OR (m.yr=s.yr AND (m.day<s.day OR (m.day=s.day AND m.scan<=s.id))) ORDER BY m.yr DESC,m.day DESC,m.scan DESC";
        try(Cursor c=db.rawQuery(sql,new String[]{""+id})){
            while(c.moveToNext()){
                if(c.isNull(3))missing.put(World.row(c.getInt(0),c.getString(1),c.getInt(2),c.getInt(4),c.getInt(5),c.getInt(6),c.getInt(7),c.getLong(9),c.getLong(10),c.getInt(8)));
                else moves.put(World.row(c.getInt(0),c.getString(1),c.getInt(2),c.getInt(3),c.getInt(4),c.getInt(5),false,c.getInt(6),c.getInt(7),c.getInt(8),c.getLong(10)));
            }
        }
        JSONArray finances=new JSONArray();
        String totals="SELECT t.scan,t.club,t.spent,t.sold,t.squad,a.day FROM transfer_totals t JOIN scans a ON a.id=t.scan JOIN scans s ON s.id=? AND a.slot=s.slot AND a.yr=s.yr WHERE a.day<s.day OR (a.day=s.day AND a.id<=s.id) ORDER BY a.day,a.played,a.id";
        try(Cursor c=db.rawQuery(totals,new String[]{""+id})){
            while(c.moveToNext())finances.put(World.row(c.getLong(0),c.getInt(1),c.getLong(2),c.getLong(3),new JSONArray(c.getString(4)),c.getInt(5)));
        }
        JSONArray loans=new JSONArray();
        String loanSql="SELECT a.id,a.yr,l.entries FROM scans a JOIN scans s ON s.id=? AND a.slot=s.slot LEFT JOIN loan_snapshots l ON l.scan=a.id WHERE a.yr=s.yr-1 OR (a.yr=s.yr AND (a.day<s.day OR (a.day=s.day AND a.id<=s.id))) ORDER BY a.yr,a.day,a.played,a.id";
        try(Cursor c=db.rawQuery(loanSql,new String[]{""+id})){
            while(c.moveToNext())loans.put(World.row(c.getLong(0),c.getInt(1),c.isNull(2)?JSONObject.NULL:new JSONArray(c.getString(2))));
        }
        // Only observations up to this snapshot are returned. A promoted player
        // retains no academy reference in the game, so earlier youth lists are evidence.
        JSONArray youth=new JSONArray();
        String youthSql="SELECT a.id,a.yr,a.day,y.entries FROM scans a JOIN scans s ON s.id=? AND a.slot=s.slot JOIN youth_snapshots y ON y.scan=a.id WHERE a.yr<s.yr OR (a.yr=s.yr AND (a.day<s.day OR (a.day=s.day AND a.id<=s.id))) ORDER BY a.yr,a.day,a.played,a.id";
        try(Cursor c=db.rawQuery(youthSql,new String[]{""+id})){
            while(c.moveToNext())youth.put(World.row(c.getLong(0),c.getInt(1),c.getInt(2),new JSONArray(c.getString(3))));
        }
        ByteArrayOutputStream result=new ByteArrayOutputStream();result.write(("{\"loanScans\":"+loans+",\"finances\":"+finances+",\"missing\":"+missing+",\"moves\":"+moves+",\"youth\":"+youth+",\"world\":").getBytes(StandardCharsets.UTF_8));
        try(InputStream in=new GZIPInputStream(new ByteArrayInputStream(bytes))){byte[] buf=new byte[32768];int n;while((n=in.read(buf))!=-1)result.write(buf,0,n);}result.write('}');return result.toByteArray();
    }
}
