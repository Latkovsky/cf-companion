package ru.cf.companion;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import dalvik.system.PathClassLoader;
import java.io.*;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;
import org.json.JSONObject;

final class Source {
    static final String GAME="com.cyberfoot.app", DIR="/data/user/0/com.cyberfoot.app/files/";
    static final String APK_HASH="b772366b0fd45e81325aa0789e46e3a36f5194cdd0867b5ccaeca20a12240411";
    static final int LIMIT=64000000;
    static String hash(byte[] data)throws Exception {
        StringBuilder s=new StringBuilder();for(byte x:MessageDigest.getInstance("SHA-256").digest(data))s.append(String.format(Locale.US,"%02x",x&255));return s.toString();
    }
    static byte[] bytes(InputStream in)throws IOException {
        try(InputStream stream=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[32768];int n;while((n=stream.read(buf))!=-1){if(out.size()+n>LIMIT)throw new IOException("Слишком большой файл");out.write(buf,0,n);}return out.toByteArray();
        }
    }
    // Only a fixed command and a validated numeric slot name are passed to su. No input from the UI.
    static byte[] su(String cmd)throws Exception {
        // Android 11+ isolates app data directories in per-app mount namespaces.
        Process p=new ProcessBuilder("su","-M","-c",cmd).start();
        ScheduledExecutorService timer=Executors.newSingleThreadScheduledExecutor();timer.schedule(()->p.destroyForcibly(),45,TimeUnit.SECONDS);
        try{byte[] data=bytes(p.getInputStream());if(p.waitFor()!=0){android.util.Log.w("CFComp","su: "+new String(bytes(p.getErrorStream()),StandardCharsets.UTF_8));throw new IOException("Нет доступа к CyberFoot. Разрешите root для CF Companion в Magisk и повторите.");}return data;}
        finally{timer.shutdownNow();p.destroy();}
    }
    // Only skip a repeat parse after a successful import in this process.
    private static String lastLive="";
    static long scan(Context ctx,Store store,boolean copy,boolean automatic,World.Progress progress)throws Exception {
        progress.at(4,"Проверка версии CyberFoot");ApplicationInfo app=ctx.getPackageManager().getApplicationInfo(GAME,0);
        if(!APK_HASH.equals(hash(bytes(new FileInputStream(app.sourceDir)))))throw new IOException("Версия игры изменилась. Нужна проверка совместимости парсера.");
        String file,digest;byte[] data;
        if(copy){
            progress.at(10,"Чтение локальной копии");
            File dir=ctx.getExternalFilesDir(null);
            File[] saves=dir==null?null:dir.listFiles(f->f.isFile()&&f.getName().matches("bf[0-9]{1,20}[.]s26"));
            if(saves==null||saves.length==0)throw new IOException("В папке Companion нет копии .s26");
            File source=Collections.max(Arrays.asList(saves),Comparator.comparingLong(File::lastModified));
            file=source.getName();data=bytes(new FileInputStream(source));digest=hash(data);
        }else{
        progress.at(10,"Поиск сохранения CyberFoot");
        String names=new String(su("cd "+DIR+" && { /system/bin/ls -1t bf*.s26 2>/dev/null || true; }"),StandardCharsets.UTF_8);
        Matcher m=Pattern.compile("(?m)^bf[0-9]{1,20}\\.s26$").matcher(names);
        if(!m.find())throw new IOException("Слот .s26 не найден. Проверьте доступ root и сохранитесь в CyberFoot.");
        file=m.group();String path=DIR+file;
        progress.at(16,"Чтение "+file);data=su("/system/bin/cat "+path);digest=hash(data);
        if(data.length<100 || !new String(su("/system/bin/sha256sum "+path),StandardCharsets.US_ASCII).startsWith(digest+" "))throw new IOException("Файл изменился во время чтения. Повторите после сохранения игры.");
        }
        if(automatic&&!copy&&store.removed(digest))return -1;
        if(automatic&&!copy&&lastLive.equals(file+":"+digest))return 0;
        progress.at(25,"Чтение игрового мира · Kryo");ClassLoader loader=new PathClassLoader(app.sourceDir,ClassLoader.getSystemClassLoader());
        Object root=new Reader().read(loader,data);JSONObject world=new World().parse(root,progress);
        progress.at(89,"Сохранение истории в SQLite");long id=store.save(file,digest,world,copy);
        lastLive=copy?"":file+":"+digest;
        android.util.Log.i("CFComp","scan="+id+" bytes="+data.length+" teams="+world.getJSONObject("teams").length()+" players="+world.getJSONObject("players").length()+" games="+world.getJSONArray("games").length()+" played="+world.getInt("played")+" checks="+world.getInt("checks")+" mismatch="+world.getInt("mismatch"));return id;
    }
}
