/* Avisos propios de la app (no oficiales), calculados sobre el pronóstico por hora.
   Lo usan la página y la tarea automática, para que ambos digan lo mismo.
   Umbrales: tormenta eléctrica (código de tiempo 95 o más); lluvia fuerte desde 15 mm/h (categoría «fuerte» de AEMET);
   viento sostenido desde 50 km/h (Beaufort 7) o ráfagas desde 60 km/h (criterio propio); índice de calor del NWS desde 41 °C
   («peligro»); UV desde 11 («extremo», OMS). */
(function (raiz) {
  'use strict';

  function calorNWS(tC, rh) {
    if (tC == null || rh == null) return null;
    var T = tC * 9 / 5 + 32, hi = 0.5 * (T + 61 + (T - 68) * 1.2 + rh * 0.094);
    if ((hi + T) / 2 >= 80) {
      hi = -42.379 + 2.04901523 * T + 10.14333127 * rh - 0.22475541 * T * rh - 0.00683783 * T * T - 0.05481717 * rh * rh +
        0.00122874 * T * T * rh + 0.00085282 * T * rh * rh - 0.00000199 * T * T * rh * rh;
      if (rh < 13 && T <= 112) hi -= ((13 - rh) / 4) * Math.sqrt(Math.max(0, 17 - Math.abs(T - 95)) / 17);
      else if (rh > 85 && T <= 87) hi += ((rh - 85) / 10) * ((87 - T) / 5);
    } else hi = (hi + T) / 2;
    return (hi - 32) * 5 / 9;
  }

  /* Modelos que se combinan en el pronóstico por hora: europeo (ECMWF), alemán (ICON) y canadiense (GEM).
     Se eligieron tras comparar 11 modelos contra lo observado en el aeropuerto de Córdoba (carpeta verificacion). */
  var MODELOS = ['ecmwf_ifs', 'icon_seamless', 'gem_seamless'];
  var LISTA_MODELOS = 'best_match,' + MODELOS.join(',');
  /* Valor combinado de la variable k en la hora i. modo: (vacío) promedio, 'med' mediana, 'dir' promedio de direcciones.
     Si ninguno de los tres modelos trae el dato (por ejemplo el UV), usa el modelo que elige Open-Meteo. */
  function combinar(H, k, i, modo) {
    var v = [], a, m, j, s;
    for (m = 0; m < MODELOS.length; m++) { a = H[k + '_' + MODELOS[m]]; if (a && a[i] != null) v.push(a[i]); }
    if (!v.length) { a = H[k + '_best_match'] || H[k]; if (a && a[i] != null) v.push(a[i]); }
    if (!v.length) return null;
    if (modo === 'med') { v.sort(function (x, y) { return x - y; }); return v[Math.floor(v.length / 2)]; }
    if (modo === 'dir') { var sx = 0, sy = 0; for (j = 0; j < v.length; j++) { sx += Math.sin(v[j] * Math.PI / 180); sy += Math.cos(v[j] * Math.PI / 180); } return (Math.atan2(sx, sy) * 180 / Math.PI + 360) % 360; }
    for (s = 0, j = 0; j < v.length; j++) s += v[j];
    return s / v.length;
  }

  var r0 = function (x) { return String(Math.round(x)); };

  /* horas: lista desde la hora actual, cada una {t:'AAAA-MM-DDTHH:MM', temp, calor, mm, code, wind, gust, uv, cape}.
     Devuelve los avisos de las próximas 24 horas. */
  function alertasPropias(horas) {
    var H = (horas || []).slice(0, 24), out = [];
    if (!H.length) return out;
    var hoy = H[0].t.slice(0, 10);
    var cuando = function (o) { return (o.t.slice(0, 10) === hoy ? 'hoy' : 'mañana') + ' a las ' + (+o.t.slice(11, 13)) + ' h'; };
    function frase(sel) {
      var a = sel[0], b = sel[sel.length - 1], fin = (+b.t.slice(11, 13) + 1) % 24;
      if (a.t.slice(0, 10) === b.t.slice(0, 10)) return (a.t.slice(0, 10) === hoy ? 'hoy' : 'mañana') + ' entre las ' + (+a.t.slice(11, 13)) + ' y las ' + fin + ' h';
      return 'desde ' + cuando(a) + ' hasta mañana a las ' + fin + ' h';
    }
    function regla(tipo, nivel, cond, texto) {
      var sel = H.filter(cond);
      if (!sel.length) return;
      var t = texto(sel);
      out.push({ id: tipo + '-' + sel[0].t.slice(0, 10), tipo: tipo, nivel: nivel, titulo: t[0], detalle: t[1] + ' ' + frase(sel) + '.', desde: sel[0].t, hasta: sel[sel.length - 1].t });
    }
    var max = function (sel, k) { return Math.max.apply(null, sel.map(function (o) { return o[k] == null ? -Infinity : o[k]; })); };

    regla('tormenta', 2, function (o) { return o.code != null && o.code >= 95; }, function (sel) {
      var gran = sel.some(function (o) { return o.code === 96 || o.code === 99 || (o.cape != null && o.cape >= 1500); });
      return [gran ? 'Tormentas fuertes, posible granizo' : 'Tormentas eléctricas', gran ? 'Tormentas con ambiente favorable al granizo' : 'Tormentas eléctricas previstas'];
    });
    regla('lluvia', 2, function (o) { return o.mm != null && o.mm >= 15; }, function (sel) {
      return ['Lluvia fuerte', 'Lluvia de hasta ' + r0(max(sel, 'mm')) + ' mm por hora'];
    });
    regla('viento', 1, function (o) { return (o.wind != null && o.wind >= 50) || (o.gust != null && o.gust >= 60); }, function (sel) {
      return ['Viento fuerte', 'Ráfagas de hasta ' + r0(Math.max(max(sel, 'gust'), max(sel, 'wind'))) + ' km/h'];
    });
    regla('calor', 2, function (o) { return o.calor != null && o.calor >= 41; }, function (sel) {
      return ['Calor peligroso', 'Índice de calor de hasta ' + r0(max(sel, 'calor')) + ' °C'];
    });
    regla('uv', 1, function (o) { return o.uv != null && Math.round(o.uv) >= 11; }, function (sel) {
      return ['UV extremo', 'Índice UV de hasta ' + r0(max(sel, 'uv'))];
    });
    return out;
  }

  var api = { alertasPropias: alertasPropias, calorNWS: calorNWS, combinar: combinar, MODELOS: MODELOS, LISTA_MODELOS: LISTA_MODELOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Reglas = api;
})(typeof self !== 'undefined' ? self : this);
