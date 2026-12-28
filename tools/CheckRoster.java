package ru.cf.companion;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import org.json.*;

// Run with app_process against a disposable copy of the ten-snapshot v3 fixture.
public class CheckRoster {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args)throws Exception {
        try(SQLiteDatabase db=SQLiteDatabase.openDatabase(args[0],null,SQLiteDatabase.OPEN_READWRITE)){
            check(db.getVersion()==3);
            db.beginTransaction();
            try{
                new Store(null).onUpgrade(db,3,4);
                try(Cursor c=db.rawQuery("SELECT name,src,dst,previous,scan,player FROM moves ORDER BY scan,player",null)){
                    int total=0;
                    while(c.moveToNext()){
                        System.out.println(c.getString(0)+" "+c.getInt(1)+" -> "+c.getString(2));
                        check(!c.getString(0).equals("Marco Ribeiro"));
                        if(c.getInt(4)==9)check(c.getString(0).equals("Dániel Póser")&&c.isNull(2)&&c.getInt(3)==8&&c.getInt(5)==6457);
                        if(c.getInt(4)==10)check(c.getString(0).equals("Ivan Perišić")&&c.isNull(2)&&c.getInt(3)==9&&c.getInt(5)==1498);
                        total++;
                    }
                    check(total==6);
                }
                JSONObject a=new JSONObject(),b=new JSONObject();
                a.put("40",World.row("Same",1,20,0,1)).put("41",World.row("Same",2,20,0,1));
                b.put("39",World.row("Same",2,20,0,1)).put("40",World.row("Same",3,20,0,1));
                a.put("45",World.row("Player",1,24,1,1));b.put("44",World.row("Player",2,24,1,1));
                Roster.from(a).compare(db,"test",20,21,2027,30,Roster.from(b));
                try(Cursor c=db.rawQuery("SELECT player,name,src,dst FROM moves WHERE slot='test'",null)){
                    check(c.getCount()==1&&c.moveToFirst()&&c.getInt(0)==44&&c.getInt(2)==1&&c.getInt(3)==2);
                }
                System.out.println("OK: migration, duplicate names, real transfer across ID shift");
            }finally{db.endTransaction();}
        }
    }
}
