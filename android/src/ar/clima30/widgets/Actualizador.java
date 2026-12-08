package ar.clima30.widgets;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

/** Baja el pronóstico y las alertas en segundo plano (cada 30 minutos y cuando se toca «actualizar») y repinta los widgets. */
public class Actualizador extends JobService {
    static final int PERIODICO = 1, YA = 2;
    static final long CADA = 30 * 60 * 1000L;

    @Override
    public boolean onStartJob(final JobParameters p) {
        final Context c = getApplicationContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    actualizar(c);
                    Pintor.todos(c);
                } finally {
                    jobFinished(p, false);
                }
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        return true;
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("clima30", Context.MODE_PRIVATE);
    }

    static JSONObject leer(Context c) {
        try {
            String s = prefs(c).getString("datos", null);
            return s == null ? null : new JSONObject(s);
        } catch (Exception e) {
            return null;
        }
    }

    /** Si falla el pronóstico se conservan las horas anteriores; si fallan las alertas, las anteriores con su hora. */
    static synchronized void actualizar(Context c) {
        long ahora = System.currentTimeMillis();
        JSONObject viejo = leer(c), datos = null;
        try {
            datos = Datos.resumir(Datos.bajar(Datos.URL_PRON), ahora);
            if (viejo != null) {
                for (String k : new String[]{"alertas", "tAlertas", "tSmn", "smnOk"}) if (viejo.has(k)) datos.put(k, viejo.get(k));
            }
        } catch (Exception e) {
            datos = viejo;
        }
        if (datos == null) return;
        try {
            Datos.ponerAlertas(datos, Datos.bajar(Datos.URL_ALERTAS), ahora);
        } catch (Exception e) { /* quedan las alertas anteriores */ }
        prefs(c).edit().putString("datos", datos.toString()).apply();
    }

    static void programar(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        for (JobInfo j : js.getAllPendingJobs()) if (j.getId() == PERIODICO) return;
        js.schedule(new JobInfo.Builder(PERIODICO, new ComponentName(c, Actualizador.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(CADA).setPersisted(true).build());
    }

    static void ya(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        js.schedule(new JobInfo.Builder(YA, new ComponentName(c, Actualizador.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(0).setOverrideDeadline(10000).build());
    }
}
