package ar.clima30.widgets;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

/** Pantalla de la app: explica cómo agregar los widgets y permite agregarlos con un toque. */
public class Principal extends Activity {
    private TextView estado;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        int m = (int) (16 * getResources().getDisplayMetrics().density);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(m, m * 2, m, m * 2);
        texto(col, "Clima 30 días · widgets", 22);
        texto(col, "Tres widgets para la pantalla de inicio con el pronóstico de " + Datos.LUGAR
                + ". Al tocarlos se abre la app Clima 30 días. Se actualizan solos cada 30 minutos, o al tocar ↻.", 15);
        boton(col, "Agregar widget «Ahora»", WidgetAhora.class);
        boton(col, "Agregar widget «Próximas horas»", WidgetHoras.class);
        boton(col, "Agregar widget «Alertas y 5 días»", WidgetDias.class);
        texto(col, "Si el botón no hace nada: mantenga apretado un lugar vacío de la pantalla de inicio, elija «Widgets» y busque «Clima 30 widgets».", 13);
        Button act = new Button(this);
        act.setText("Actualizar ahora");
        act.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                Actualizador.programar(Principal.this);
                Actualizador.ya(Principal.this);
                Toast.makeText(Principal.this, "Actualizando…", Toast.LENGTH_SHORT).show();
            }
        });
        col.addView(act);
        Button abrir = new Button(this);
        abrir.setText("Abrir Clima 30 días");
        abrir.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Datos.URL_APP)));
            }
        });
        col.addView(abrir);
        estado = texto(col, "", 13);
        texto(col, "Pronóstico: Open-Meteo, combinación de los modelos ECMWF, ICON y GEM. Alertas: Servicio Meteorológico Nacional (CC BY 4.0), leídas de la app. "
                + "Los widgets no usan la ubicación del teléfono.", 12);
        ScrollView sv = new ScrollView(this);
        sv.setFitsSystemWindows(true);
        sv.addView(col);
        setContentView(sv);
        Actualizador.programar(this);
    }

    @Override
    protected void onResume() {
        super.onResume();
        JSONObject d = Actualizador.leer(this);
        estado.setText(d == null ? "Todavía no se bajaron datos." : "Última actualización del pronóstico: " + Datos.local(d, d.optLong("t", 0), "d/M HH:mm") + ".");
        if (d == null) Actualizador.ya(this);
    }

    private TextView texto(LinearLayout col, String t, int sp) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(sp);
        v.setPadding(0, 0, 0, (int) (12 * getResources().getDisplayMetrics().density));
        col.addView(v);
        return v;
    }

    private void boton(LinearLayout col, String t, final Class<?> clase) {
        Button bt = new Button(this);
        bt.setText(t);
        bt.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                AppWidgetManager m = AppWidgetManager.getInstance(Principal.this);
                if (m.isRequestPinAppWidgetSupported()) m.requestPinAppWidget(new ComponentName(Principal.this, clase), null, null);
                else Toast.makeText(Principal.this, "Agréguelo desde la pantalla de inicio: mantenga apretado, «Widgets».", Toast.LENGTH_LONG).show();
            }
        });
        col.addView(bt);
    }
}
