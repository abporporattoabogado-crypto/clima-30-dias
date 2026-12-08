package ar.clima30.widgets;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** Datos de los widgets: descarga, combinación de modelos y textos. Sin dependencias de Android, para poder probarlo aparte. */
public final class Datos {
    private Datos() {}

    static final String LUGAR = "Río Ceballos";
    static final double LAT = -31.1697, LON = -64.3175; /* coordenadas públicas de la ciudad, las mismas de la app */
    /* mismos tres modelos que combina la app en el pronóstico por hora */
    static final String[] MODELOS = {"ecmwf_ifs", "icon_seamless", "gem_seamless"};
    static final String URL_PRON = "https://api.open-meteo.com/v1/forecast?latitude=" + LAT + "&longitude=" + LON
            + "&timezone=auto&wind_speed_unit=kmh&forecast_days=7&models=best_match,ecmwf_ifs,icon_seamless,gem_seamless"
            + "&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day";
    static final String URL_ALERTAS = "https://raw.githubusercontent.com/abporporattoabogado-crypto/clima-30-dias/main/alertas.json";
    static final String URL_APP = "https://abporporattoabogado-crypto.github.io/clima-30-dias/";
    static final long VIEJO_ALERTAS = 2 * 60 * 60 * 1000L; /* pasadas 2 horas sin datos del SMN no se afirma que no hay alertas */
    static final Locale ES = new Locale("es", "AR");

    static String bajar(String dir) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(dir).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "clima30-widgets");
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            InputStream in = c.getInputStream();
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) o.write(b, 0, n);
            return o.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    /** Igual que Reglas.combinar de la app: promedio de los tres modelos; 'm' = valor del medio; 'd' = dirección media. */
    static Double combinar(JSONObject h, String k, int i, char modo) throws JSONException {
        double[] v = new double[MODELOS.length + 1];
        int n = 0;
        for (String m : MODELOS) {
            JSONArray a = h.optJSONArray(k + "_" + m);
            if (a != null && i < a.length() && !a.isNull(i)) v[n++] = a.getDouble(i);
        }
        if (n == 0) {
            JSONArray a = h.optJSONArray(k + "_best_match");
            if (a == null) a = h.optJSONArray(k);
            if (a != null && i < a.length() && !a.isNull(i)) v[n++] = a.getDouble(i);
        }
        if (n == 0) return null;
        if (modo == 'm') {
            Arrays.sort(v, 0, n);
            return v[n / 2];
        }
        if (modo == 'd') {
            double sx = 0, sy = 0;
            for (int j = 0; j < n; j++) {
                sx += Math.sin(Math.toRadians(v[j]));
                sy += Math.cos(Math.toRadians(v[j]));
            }
            return (Math.toDegrees(Math.atan2(sx, sy)) + 360) % 360;
        }
        double s = 0;
        for (int j = 0; j < n; j++) s += v[j];
        return s / n;
    }

    private static void poner(JSONObject o, String clave, Double x) throws JSONException {
        if (x != null && !x.isNaN() && !x.isInfinite()) o.put(clave, x.doubleValue());
    }

    /** Convierte la respuesta de Open-Meteo en la lista de horas que guardan los widgets. */
    static JSONObject resumir(String pron, long ahora) throws JSONException {
        JSONObject j = new JSONObject(pron), h = j.getJSONObject("hourly");
        JSONArray t = h.getJSONArray("time"), hs = new JSONArray();
        for (int i = 0; i < t.length(); i++) {
            Double temp = combinar(h, "temperature_2m", i, 'p');
            if (temp == null) continue;
            JSONObject o = new JSONObject();
            o.put("t", t.getString(i));
            poner(o, "temp", temp);
            poner(o, "feel", combinar(h, "apparent_temperature", i, 'p'));
            poner(o, "pp", combinar(h, "precipitation_probability", i, 'p'));
            poner(o, "mm", combinar(h, "precipitation", i, 'p'));
            poner(o, "cod", combinar(h, "weather_code", i, 'm'));
            poner(o, "viento", combinar(h, "wind_speed_10m", i, 'p'));
            poner(o, "raf", combinar(h, "wind_gusts_10m", i, 'p'));
            poner(o, "dir", combinar(h, "wind_direction_10m", i, 'd'));
            poner(o, "dia", combinar(h, "is_day", i, 'm'));
            hs.put(o);
        }
        if (hs.length() == 0) throw new JSONException("sin horas");
        JSONObject r = new JSONObject();
        r.put("t", ahora);
        r.put("off", j.optInt("utc_offset_seconds", -10800));
        r.put("horas", hs);
        return r;
    }

    /** Agrega a los datos las alertas oficiales que la tarea de la app marcó para el lugar. */
    static void ponerAlertas(JSONObject datos, String txt, long ahora) throws JSONException {
        JSONObject j = new JSONObject(txt), en = j.optJSONObject("enLugares");
        JSONArray ids = en == null ? null : en.optJSONArray(LUGAR), of = j.optJSONArray("oficiales"), out = new JSONArray();
        if (ids != null && of != null) {
            for (int i = 0; i < of.length(); i++) {
                JSONObject a = of.getJSONObject(i);
                String id = a.optString("id");
                boolean esta = false;
                for (int k = 0; k < ids.length(); k++) if (id.equals(ids.optString(k))) esta = true;
                if (!esta) continue;
                JSONObject o = new JSONObject();
                o.put("nivel", a.optInt("nivel", 0));
                o.put("titular", a.optString("titular"));
                o.put("vence", milis(a.optString("vence")));
                out.put(o);
            }
        }
        datos.put("alertas", out);
        datos.put("tAlertas", ahora);
        datos.put("tSmn", milis(j.optString("actualizado")));
        datos.put("smnOk", j.optBoolean("smnOk", false) && ids != null);
    }

    static long milis(String iso) {
        try {
            return java.time.Instant.parse(iso).toEpochMilli();
        } catch (Exception e) {
            return 0;
        }
    }

    /* ---------- lectura para pintar ---------- */

    private static String formato(String patron, long ms) {
        SimpleDateFormat f = new SimpleDateFormat(patron, ES);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(ms));
    }

    /** Hora local del lugar (la que usa Open-Meteo), como texto. */
    static String local(JSONObject d, long ms, String patron) {
        return formato(patron, ms + d.optInt("off", -10800) * 1000L);
    }

    /** Posición de la hora actual en la lista; -1 si los datos ya no la cubren. */
    static int indice(JSONObject d, long ahora) {
        JSONArray hs = d.optJSONArray("horas");
        if (hs == null) return -1;
        String clave = local(d, ahora, "yyyy-MM-dd'T'HH");
        for (int i = 0; i < hs.length(); i++) {
            String t = hs.optJSONObject(i).optString("t");
            if (t.length() >= 13 && t.substring(0, 13).compareTo(clave) >= 0) return t.substring(0, 13).equals(clave) || i > 0 ? i : -1;
        }
        return -1;
    }

    static String r0(double x) {
        return String.valueOf(Math.round(x));
    }

    static String mm(double x) {
        return x >= 9.95 ? r0(x) : String.format(ES, "%.1f", x);
    }

    static String rumbo(double g) {
        String[] r = {"N", "NE", "E", "SE", "S", "SO", "O", "NO"};
        return r[(int) Math.round(((g % 360) + 360) % 360 / 45) % 8];
    }

    /** Ícono y texto del código de tiempo WMO, con los mismos nombres que usa la app. */
    static String[] tiempo(int c, boolean dia) {
        String sol = dia ? "☀️" : "🌙";
        if (c == 0) return new String[]{sol, "Despejado"};
        if (c == 1) return new String[]{sol, "Mayormente despejado"};
        if (c == 2) return new String[]{dia ? "⛅" : "☁️", "Parcialmente nublado"};
        if (c == 3) return new String[]{"☁️", "Nublado"};
        if (c == 45 || c == 48) return new String[]{"🌫️", "Niebla"};
        if (c >= 51 && c <= 57) return new String[]{"🌦️", "Llovizna"};
        if (c >= 61 && c <= 67) return new String[]{"🌧️", "Lluvia"};
        if (c >= 71 && c <= 77) return new String[]{"❄️", "Nieve"};
        if (c >= 80 && c <= 82) return new String[]{"🌦️", "Chaparrones"};
        if (c == 85 || c == 86) return new String[]{"❄️", "Chaparrones de nieve"};
        if (c == 96 || c == 99) return new String[]{"⛈️", "Tormenta con granizo"};
        if (c >= 95) return new String[]{"⛈️", "Tormenta"};
        return new String[]{"☁️", "Nublado"};
    }

    static String pie(JSONObject d, long ahora) {
        long t = d.optLong("t", 0);
        boolean hoy = local(d, t, "yyyy-MM-dd").equals(local(d, ahora, "yyyy-MM-dd"));
        return "act. " + local(d, t, hoy ? "HH:mm" : "d/M HH:mm");
    }

    /** Widget «Ahora»: ícono, temperatura, estado, detalle y pie. Null si no hay datos para esta hora. */
    static String[] ahora(JSONObject d, long ahora) {
        int k = indice(d, ahora);
        if (k < 0) return null;
        JSONObject o = d.optJSONArray("horas").optJSONObject(k);
        String[] w = tiempo((int) Math.round(o.optDouble("cod", 3)), o.optDouble("dia", 1) != 0);
        StringBuilder det = new StringBuilder();
        if (o.has("pp")) det.append("Lluvia ").append(r0(o.optDouble("pp"))).append(" %");
        if (o.has("viento")) {
            if (det.length() > 0) det.append(" · ");
            det.append("Viento ").append(r0(o.optDouble("viento")));
            if (o.has("dir")) det.append(" ").append(rumbo(o.optDouble("dir")));
        }
        return new String[]{w[0], r0(o.optDouble("temp")) + "°", w[1], det.toString(),
                "Pronóstico " + Integer.parseInt(o.optString("t").substring(11, 13)) + " h · " + pie(d, ahora)};
    }

    /** Widget «Próximas horas»: n columnas con hora, ícono, temperatura y probabilidad de lluvia. */
    static String[][] horas(JSONObject d, long ahora, int n) {
        int k = indice(d, ahora);
        JSONArray hs = d.optJSONArray("horas");
        if (k < 0 || k + 1 >= hs.length()) return null;
        String[][] out = new String[n][];
        for (int i = 0; i < n; i++) {
            JSONObject o = hs.optJSONObject(k + 1 + i);
            if (o == null) {
                out[i] = new String[]{"", "", "", ""};
                continue;
            }
            String[] w = tiempo((int) Math.round(o.optDouble("cod", 3)), o.optDouble("dia", 1) != 0);
            out[i] = new String[]{Integer.parseInt(o.optString("t").substring(11, 13)) + " h", w[0], r0(o.optDouble("temp")) + "°",
                    o.has("pp") ? r0(o.optDouble("pp")) + " %" : ""};
        }
        return out;
    }

    /** Widget «Alertas y 5 días»: n filas con día, ícono, mínima y máxima, y lluvia. Se calcula con las horas combinadas. */
    static String[][] dias(JSONObject d, long ahora, int n) {
        JSONArray hs = d.optJSONArray("horas");
        if (hs == null || indice(d, ahora) < 0) return null;
        String hoy = local(d, ahora, "yyyy-MM-dd");
        String[][] out = new String[n][];
        int fila = 0;
        String dia = null;
        double tmax = 0, tmin = 0, suma = 0, pmax = -1;
        int cuenta = 0, nCod = 0;
        boolean tormenta = false;
        double[] cods = new double[24];
        for (int i = 0; i <= hs.length() && fila < n; i++) {
            JSONObject o = i < hs.length() ? hs.optJSONObject(i) : null;
            String f = o == null ? null : o.optString("t").substring(0, 10);
            if (dia != null && !dia.equals(f)) {
                if (dia.compareTo(hoy) >= 0 && cuenta >= 12) {
                    String ic;
                    if (tormenta) ic = "⛈️";
                    else if (pmax >= 60 && suma >= 3) ic = "🌧️";
                    else if (pmax >= 30) ic = "🌦️";
                    else {
                        Arrays.sort(cods, 0, nCod);
                        ic = nCod == 0 ? "☁️" : tiempo((int) Math.round(cods[nCod / 2]), true)[0];
                    }
                    String nombre = dia.equals(hoy) ? "Hoy" : formato("EEE d", milis(dia + "T12:00:00Z")).replace(".", "");
                    out[fila++] = new String[]{nombre, ic, r0(tmin) + "° / " + r0(tmax) + "°",
                            (pmax >= 0 ? r0(pmax) + " %" : "") + (suma >= 0.05 ? " · " + mm(suma) + " mm" : "")};
                }
                cuenta = 0;
                nCod = 0;
                suma = 0;
                pmax = -1;
                tormenta = false;
            }
            if (o == null) break;
            dia = f;
            double t = o.optDouble("temp");
            if (cuenta == 0) {
                tmax = t;
                tmin = t;
            } else {
                tmax = Math.max(tmax, t);
                tmin = Math.min(tmin, t);
            }
            cuenta++;
            suma += o.optDouble("mm", 0);
            if (o.has("pp")) pmax = Math.max(pmax, o.optDouble("pp"));
            double c = o.optDouble("cod", 3);
            if (c >= 95) tormenta = true;
            int hh = Integer.parseInt(o.optString("t").substring(11, 13));
            if (hh >= 7 && hh <= 20 && nCod < 24) cods[nCod++] = c; /* el ícono del cielo mira las horas de día */
        }
        if (fila == 0) return null;
        for (; fila < n; fila++) out[fila] = new String[]{"", "", "", ""};
        return out;
    }

    /** Línea de alertas: [texto, nivel]. Nivel -1 = sin datos recientes; 0 = sin alertas; 1 a 3 = amarillo, naranja, rojo. */
    static String[] alerta(JSONObject d, long ahora) {
        JSONArray al = d.optJSONArray("alertas");
        long t = d.optLong("tAlertas", 0), smn = d.optLong("tSmn", 0);
        if (al == null || !d.optBoolean("smnOk", false) || ahora - t > VIEJO_ALERTAS || ahora - smn > VIEJO_ALERTAS)
            return new String[]{"Alertas del SMN: sin datos recientes", "-1"};
        JSONObject mayor = null;
        int n = 0;
        for (int i = 0; i < al.length(); i++) {
            JSONObject a = al.optJSONObject(i);
            if (a.optLong("vence", 0) <= ahora) continue;
            n++;
            if (mayor == null || a.optInt("nivel") > mayor.optInt("nivel")) mayor = a;
        }
        if (mayor == null) return new String[]{"Sin alertas del SMN para " + LUGAR, "0"};
        String tit = mayor.optString("titular").trim();
        if (tit.length() > 1) tit = tit.substring(0, 1).toUpperCase(ES) + tit.substring(1).toLowerCase(ES);
        return new String[]{"⚠ " + tit + (n > 1 ? " (+" + (n - 1) + ")" : ""), String.valueOf(Math.max(1, Math.min(3, mayor.optInt("nivel", 1))))};
    }
}
