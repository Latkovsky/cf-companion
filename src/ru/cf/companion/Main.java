package ru.cf.companion;
import android.app.*;
import android.os.*;
import android.webkit.*;
import android.graphics.*;
import android.view.*;
import java.io.*;
import java.util.concurrent.*;
import org.json.JSONObject;

public final class Main extends Activity {
    static final String HOST="https://companion.invalid/";
    static final ExecutorService worker=Executors.newSingleThreadExecutor();
    static volatile boolean busy;
    static volatile String status="";
    static volatile int percent;
    static volatile Main active;
    static Store store;
    WebView web;
    boolean started;
    @Override protected void onStart(){
        super.onStart();
        if(started&&web!=null)web.evaluateJavascript("window.refreshLive && window.refreshLive()",null);
        started=true;
    }
    public void onCreate(Bundle b){
        super.onCreate(b);if(store==null)store=new Store(getApplicationContext());
        web=new WebView(this);web.setBackgroundColor(Color.rgb(9,14,23));
        getWindow().setStatusBarColor(Color.rgb(9,14,23));getWindow().setNavigationBarColor(Color.rgb(13,20,31));
        android.widget.FrameLayout frame=new android.widget.FrameLayout(this);frame.addView(web);
        frame.setOnApplyWindowInsetsListener((v,ins)->{Insets system=ins.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(system.left,system.top,system.right,system.bottom);return WindowInsets.CONSUMED;});
        WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setBlockNetworkLoads(true);s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.addJavascriptInterface(new Actions(),"CF");
        web.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                String u=r.getUrl().toString();
                try{if(!u.startsWith(HOST))throw new IOException();String path=u.substring(HOST.length());
                    if(path.matches("world/[0-9]+"))return new WebResourceResponse("application/json","utf-8",new ByteArrayInputStream(store.body(Long.parseLong(path.substring(6)))));
                    if(path.equals("index.json"))return new WebResourceResponse("application/json","utf-8",new ByteArrayInputStream(store.index().getBytes("UTF-8")));
                    if(!path.matches("(index.html|style.css|history.js|app.js|crests.json|tournaments.json|(?:crests|tournaments|flags)/[a-zA-Z0-9_-]+\\.webp|tournaments/trophy-[0-9]+\\.png)"))throw new IOException();
                    String type=path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":path.endsWith(".png")?"image/png":path.endsWith(".webp")?"image/webp":path.endsWith(".json")?"application/json":"text/html";
                    return new WebResourceResponse(type,"utf-8",getAssets().open(path));
                }catch(Exception ex){return new WebResourceResponse("text/plain","UTF-8",404,"Not found",null,new ByteArrayInputStream(new byte[0]));}
            }
            public void onPageFinished(WebView v,String url){if(busy)notifyPage();}
        });
        if(Build.VERSION.SDK_INT>=33){
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::navigateBack);
        }
        setContentView(frame);active=this;getExternalFilesDir(null);web.loadUrl(HOST+"index.html");
    }
    @Override public void onBackPressed(){navigateBack();}
    private void navigateBack(){
        web.evaluateJavascript("window.backPage && window.backPage()",result->{
            // Only an explicit false at the root means the user wants to leave.
            if(active==this && "false".equals(result))moveTaskToBack(true);
        });
    }
    public void onDestroy(){if(active==this)active=null;web.destroy();super.onDestroy();}
    static void notifyPage(){Main m=active;if(m!=null)m.runOnUiThread(()->{if(active==m)m.web.evaluateJavascript("window.progress && progress("+percent+","+JSONObject.quote(status)+","+busy+")",null);});}
    static void progress(int n,String t){percent=n;status=t;notifyPage();}
    public final class Actions {
        @JavascriptInterface public void scan(boolean copy){startScan(copy,false);}
        @JavascriptInterface public void refresh(){startScan(false,true);}
        private void removed(long id,boolean whole,boolean ok){
            Main m=active;
            if(m!=null)m.runOnUiThread(()->{
                if(active==m)m.web.evaluateJavascript("window.archiveRemoved && window.archiveRemoved("+id+","+whole+","+ok+")",null);
            });
        }
        @JavascriptInterface public void removeArchive(long id,String slot,long checked,int expectedCount){
            boolean whole=expectedCount>0;
            if(busy){removed(id,whole,false);return;}
            busy=true;
            worker.execute(()->{
                boolean ok=false;
                try{store.removeArchive(id,slot,checked,expectedCount);ok=true;}
                catch(Exception e){android.util.Log.e("CFComp","Archive removal failed",e);}
                finally{busy=false;removed(id,whole,ok);}
            });
        }
        private void startScan(boolean copy,boolean automatic){
            if(busy)return;busy=true;progress(1,"Начинаем проверку");worker.execute(()->{
                try{long id=Source.scan(getApplicationContext(),store,copy,automatic,Main::progress);busy=false;progress(id<=0?99:100,id<0?"Этот снимок удалён. Для возврата обновите вручную.":id==0?"Сохранение не изменилось":copy?"Импортирована локальная копия":"Сохранение обновлено");}
                catch(Throwable e){android.util.Log.e("CFComp","Import failed",e);busy=false;progress(0,e instanceof IOException?e.getMessage():"Не удалось прочитать сохранение. Проверьте версию игры и доступ root. История сохранена.");}
            });
        }
    }
}
