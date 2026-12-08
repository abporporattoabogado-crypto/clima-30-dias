package ar.clima30.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** Arma la vista de cada widget con los datos guardados. */
final class Pintor {
    private Pintor() {}

    static final int AHORA = 0, HORAS = 1, DIAS = 2;
    static final String REFRESCAR = "ar.clima30.widgets.REFRESCAR";
    static final Class<?>[] CLASES = {WidgetAhora.class, WidgetHoras.class, WidgetDias.class};
    static final int[] H_HORA = {R.id.h0, R.id.h1, R.id.h2, R.id.h3, R.id.h4, R.id.h5}, H_ICO = {R.id.i0, R.id.i1, R.id.i2, R.id.i3, R.id.i4, R.id.i5},
            H_TEMP = {R.id.t0, R.id.t1, R.id.t2, R.id.t3, R.id.t4, R.id.t5}, H_PP = {R.id.p0, R.id.p1, R.id.p2, R.id.p3, R.id.p4, R.id.p5};
    static final int[] D_DIA = {R.id.d0, R.id.d1, R.id.d2, R.id.d3, R.id.d4}, D_ICO = {R.id.di0, R.id.di1, R.id.di2, R.id.di3, R.id.di4},
            D_TEMP = {R.id.dt0, R.id.dt1, R.id.dt2, R.id.dt3, R.id.dt4}, D_LL = {R.id.dl0, R.id.dl1, R.id.dl2, R.id.dl3, R.id.dl4};
    static final int[] FONDO_ALERTA = {0x29FFFFFF, 0xFFE6B040, 0xFFF28F58, 0xFFF06E66}, TEXTO_ALERTA = {0xFFEAF0F6, 0xFF1B1300, 0xFF2A0F00, 0xFF2A0503};

    static void todos(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int tipo = 0; tipo < CLASES.length; tipo++) pintar(c, m, m.getAppWidgetIds(new ComponentName(c, CLASES[tipo])), tipo);
    }

    static void pintar(Context c, AppWidgetManager m, int[] ids, int tipo) {
        if (ids == null || ids.length == 0) return;
        JSONObject d = Actualizador.leer(c);
        long ahora = System.currentTimeMillis();
        RemoteViews v = tipo == AHORA ? ahora(c, d, ahora) : tipo == HORAS ? horas(c, d, ahora) : dias(c, d, ahora);
        int inmutable = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        v.setOnClickPendingIntent(R.id.raiz, PendingIntent.getActivity(c, 0,
                new Intent(Intent.ACTION_VIEW, Uri.parse(Datos.URL_APP)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), inmutable));
        v.setOnClickPendingIntent(R.id.refrescar, PendingIntent.getBroadcast(c, tipo, new Intent(c, CLASES[tipo]).setAction(REFRESCAR), inmutable));
        for (int id : ids) m.updateAppWidget(id, v);
    }

    private static RemoteViews ahora(Context c, JSONObject d, long ahora) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_ahora);
        String[] a = d == null ? null : Datos.ahora(d, ahora);
        v.setTextViewText(R.id.lugar, Datos.LUGAR);
        if (a == null) {
            v.setTextViewText(R.id.icono, "");
            v.setTextViewText(R.id.temp, "–");
            v.setTextViewText(R.id.desc, d == null ? "Cargando…" : "Sin datos recientes");
            v.setTextViewText(R.id.det, "Toque ↻ para actualizar");
            v.setTextViewText(R.id.pie, d == null ? "" : Datos.pie(d, ahora));
            return v;
        }
        v.setTextViewText(R.id.icono, a[0]);
        v.setTextViewText(R.id.temp, a[1]);
        v.setTextViewText(R.id.desc, a[2]);
        v.setTextViewText(R.id.det, a[3]);
        v.setTextViewText(R.id.pie, a[4]);
        return v;
    }

    private static RemoteViews horas(Context c, JSONObject d, long ahora) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_horas);
        String[][] h = d == null ? null : Datos.horas(d, ahora, H_HORA.length);
        v.setTextViewText(R.id.lugar, Datos.LUGAR + " · próximas horas");
        v.setTextViewText(R.id.pie, d == null ? "Cargando…" : h == null ? "Sin datos recientes · toque ↻" : Datos.pie(d, ahora));
        for (int i = 0; i < H_HORA.length; i++) {
            v.setTextViewText(H_HORA[i], h == null ? "" : h[i][0]);
            v.setTextViewText(H_ICO[i], h == null ? "" : h[i][1]);
            v.setTextViewText(H_TEMP[i], h == null ? "" : h[i][2]);
            v.setTextViewText(H_PP[i], h == null ? "" : h[i][3]);
        }
        return v;
    }

    private static RemoteViews dias(Context c, JSONObject d, long ahora) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_dias);
        String[][] f = d == null ? null : Datos.dias(d, ahora, D_DIA.length);
        v.setTextViewText(R.id.lugar, Datos.LUGAR + " · alertas y 5 días");
        v.setTextViewText(R.id.pie, d == null ? "Cargando…" : f == null ? "Sin datos recientes · toque ↻" : Datos.pie(d, ahora));
        String[] al = d == null ? new String[]{"Alertas del SMN: sin datos recientes", "-1"} : Datos.alerta(d, ahora);
        int nivel = Math.max(0, Integer.parseInt(al[1]));
        v.setTextViewText(R.id.alerta, al[0]);
        v.setInt(R.id.alerta, "setBackgroundColor", FONDO_ALERTA[nivel]);
        v.setTextColor(R.id.alerta, TEXTO_ALERTA[nivel]);
        for (int i = 0; i < D_DIA.length; i++) {
            v.setTextViewText(D_DIA[i], f == null ? "" : f[i][0]);
            v.setTextViewText(D_ICO[i], f == null ? "" : f[i][1]);
            v.setTextViewText(D_TEMP[i], f == null ? "" : f[i][2]);
            v.setTextViewText(D_LL[i], f == null ? "" : f[i][3]);
        }
        return v;
    }
}
