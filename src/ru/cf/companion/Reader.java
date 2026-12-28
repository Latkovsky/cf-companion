package ru.cf.companion;
import java.io.*;
import java.lang.reflect.*;
import java.util.*;

// Adapter for the pinned Cyberfoot.260630 data model. No game Activities or game constructors.
final class Reader implements InvocationHandler {
    private Object standard, blank;
    public Object invoke(Object proxy, Method m,Object[] args)throws Throwable {
        return m.invoke(((Class<?>)args[0]).getName().startsWith("java.") ? standard : blank,args);
    }
    Object read(ClassLoader loader, byte[] bytes)throws Exception {
        Class<?> k=loader.loadClass("com.esotericsoftware.kryo.Kryo");
        Class<?> i=loader.loadClass("com.esotericsoftware.kryo.io.Input");
        Object in=i.getConstructor(InputStream.class).newInstance(new ByteArrayInputStream(bytes));
        Object kryo=k.getConstructor().newInstance();
        k.getMethod("setClassLoader",ClassLoader.class).invoke(kryo,loader);
        String strategy="org.objenesis.strategy.";
        Class<?> it=loader.loadClass(strategy+"InstantiatorStrategy");
        standard=k.getMethod("getInstantiatorStrategy").invoke(kryo);
        blank=loader.loadClass(strategy+"StdInstantiatorStrategy").getConstructor().newInstance();
        k.getMethod("setInstantiatorStrategy",it).invoke(kryo,Proxy.newProxyInstance(loader,new Class[]{it},this));
        Object root=k.getMethod("readClassAndObject",i).invoke(kryo,in);
        if(!root.getClass().getName().equals("best.j") || ((Number)i.getMethod("total").invoke(in)).longValue()!=bytes.length)
            throw new IOException("Сохранение прочитано не полностью");
        return root;
    }
}
