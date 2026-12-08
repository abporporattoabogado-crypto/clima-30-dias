package ar.clima30.widgets;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;

import org.json.JSONObject;

/** Comportamiento común de los tres widgets. */
abstract class WidgetBase extends AppWidgetProvider {
    abstract int tipo();

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        Pintor.pintar(c, m, ids, tipo());
        Actualizador.programar(c);
        JSONObject d = Actualizador.leer(c);
        if (d == null || System.currentTimeMillis() - d.optLong("t", 0) > Actualizador.CADA) Actualizador.ya(c);
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (Pintor.REFRESCAR.equals(i.getAction())) {
            Actualizador.programar(c);
            Actualizador.ya(c);
            return;
        }
        super.onReceive(c, i);
    }
}
