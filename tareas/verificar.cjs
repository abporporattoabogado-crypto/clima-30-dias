#!/usr/bin/env node
/* Verificación automática del pronóstico a 1 día de la app en Córdoba.
   - Pronóstico: lo que cada modelo decía un día antes (API «Previous Runs» de Open-Meteo), combinado igual que la app:
     promedio por hora de ECMWF, ICON y GEM.
   - Medición: registros por hora de las estaciones del SMN (datos abiertos, archivo «datohorario», que se publica con uno o dos días de demora).
   - Lluvia observada: solo para el aeropuerto, a partir de sus informes METAR (archivo de la Universidad Estatal de Iowa),
     con la misma regla de la verificación del 7/12/2026: hubo lluvia si algún informe trae RA, DZ, GR, GS o SH (sin contar «en las cercanías»).
   Escribe verificacion/acierto.json. Uso: node tareas/verificar.cjs [días hacia atrás] */
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..'), SALIDA = path.join(raiz, 'verificacion', 'acierto.json');
const { MODELOS } = require('../reglas.js');
const UA = 'clima-30-dias (app personal del clima; github.com/abporporattoabogado-crypto/clima-30-dias)';
const ZONA = 'America/Argentina/Cordoba';
const ESTACIONES = [
  { clave: 'aero', nombre: 'Córdoba Aeropuerto', smn: 'CORDOBA AERO', lat: -31.32, lon: -64.21, metar: 'SACO' },
  { clave: 'obs', nombre: 'Córdoba Observatorio', smn: 'CORDOBA OBSERVATORIO', lat: -31.417, lon: -64.183 }
];
const MIN_HORAS = 20, LLUVIA_MM = 1, GUARDAR_DIAS = 400;

const espera = ms => new Promise(r => setTimeout(r, ms));
async function traer(url, intentos, binario) {
  let ultimo;
  for (let i = 0; i < (intentos || 4); i++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 60000);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: c.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return binario ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) { ultimo = e; await espera(4000 * (i + 1)); } finally { clearTimeout(t); }
  }
  throw ultimo;
}
const fechaLocal = ms => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date(ms)); /* AAAA-MM-DD */
const sumarDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/* archivo del SMN: "06122026     0  19.5   81  1011.9  340    7     CORDOBA AERO" (hora oficial argentina) */
function leerHorario(txt) {
  const out = {};
  txt.split(/\r?\n/).forEach(l => {
    const m = l.match(/^(\d{2})(\d{2})(\d{4})\s+(\d{1,2})\s+(-?\d+(?:\.\d+)?)\s+(\d+)\s+(\d+(?:\.\d+)?)\s+(\d+)\s+(\d+)\s+(.+?)\s*$/);
    if (!m) return;
    const e = ESTACIONES.find(x => x.smn === m[10].trim().toUpperCase()); if (!e) return;
    const f = m[3] + '-' + m[2] + '-' + m[1];
    ((out[e.clave] = out[e.clave] || {})[f] = out[e.clave][f] || {})[+m[4]] = { t: +m[5], w: +m[9] };
  });
  return out;
}
async function medicionesSMN(fechas) {
  const out = {}, faltan = [];
  for (const f of fechas) {
    try {
      const b = await traer('https://ssl.smn.gob.ar/dpd/descarga_opendata.php?file=observaciones/datohorario' + f.replace(/-/g, '') + '.txt', 3, true);
      const dia = leerHorario(new TextDecoder('latin1').decode(b));
      if (!Object.keys(dia).length) { faltan.push(f); continue; }
      for (const k in dia) Object.assign(out[k] = out[k] || {}, dia[k]);
    } catch (e) { faltan.push(f); }
    await espera(300);
  }
  return { out, faltan };
}
/* pronóstico emitido un día antes, combinado como en la app (promedio de los modelos que traen dato) */
async function pronostico(e, desde, hasta) {
  const u = 'https://previous-runs-api.open-meteo.com/v1/forecast?latitude=' + e.lat + '&longitude=' + e.lon + '&timezone=' + encodeURIComponent(ZONA) +
    '&wind_speed_unit=kmh&start_date=' + desde + '&end_date=' + hasta + '&models=' + MODELOS.join(',') +
    '&hourly=temperature_2m_previous_day1,wind_speed_10m_previous_day1,precipitation_previous_day1';
  const H = JSON.parse(await traer(u, 5)).hourly, out = {};
  const comb = (k, i) => { const v = MODELOS.map(m => (H[k + '_previous_day1_' + m] || [])[i]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  H.time.forEach((t, i) => {
    const temp = comb('temperature_2m', i); if (temp == null) return;
    (out[t.slice(0, 10)] = out[t.slice(0, 10)] || {})[+t.slice(11, 13)] = { t: temp, w: comb('wind_speed_10m', i), p: comb('precipitation', i) };
  });
  return out;
}
async function lluviaMetar(estacion, desde, hasta) {
  const a = desde.split('-'), b = sumarDias(hasta, 1).split('-');
  const u = 'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=' + estacion + '&data=wxcodes&year1=' + a[0] + '&month1=' + (+a[1]) + '&day1=' + (+a[2]) +
    '&year2=' + b[0] + '&month2=' + (+b[1]) + '&day2=' + (+b[2]) + '&tz=' + encodeURIComponent(ZONA) + '&format=onlycomma&latlon=no&missing=M&report_type=3&report_type=4';
  const out = {};
  (await traer(u, 4)).split(/\r?\n/).slice(1).forEach(l => {
    const f = l.split(','); if (f.length < 3) return;
    const d = f[1].slice(0, 10), o = out[d] = out[d] || { n: 0, lluvia: false };
    o.n++;
    if (f[2] !== 'M') f[2].split(' ').forEach(c => { if (c.indexOf('VC') !== 0 && /RA|DZ|GR|GS|SH/.test(c)) o.lluvia = true; });
  });
  return out;
}
const r2 = x => Math.round(x * 100) / 100;
function resumen(dias, fechas) {
  const e = { tx: [], tn: [], w: [] }, ll = { obs: 0, acert: 0, pron: 0, falsas: 0, n: 0 }; let th = 0, nth = 0;
  fechas.forEach(f => {
    const d = dias[f]; if (!d) return;
    e.tx.push(d.tx[0] - d.tx[1]); e.tn.push(d.tn[0] - d.tn[1]);
    if (d.w) e.w.push(d.w[0] - d.w[1]);
    th += d.th[0]; nth += d.th[1];
    if (d.ll) { ll.n++; if (d.ll[1]) { ll.obs++; if (d.ll[0]) ll.acert++; } if (d.ll[0]) { ll.pron++; if (!d.ll[1]) ll.falsas++; } }
  });
  if (!e.tx.length) return null;
  const ema = v => v.length ? r2(v.reduce((a, b) => a + Math.abs(b), 0) / v.length) : null, sesgo = v => v.length ? r2(v.reduce((a, b) => a + b, 0) / v.length) : null;
  return { dias: e.tx.length, tx: ema(e.tx), txSesgo: sesgo(e.tx), tn: ema(e.tn), tnSesgo: sesgo(e.tn), hora: nth ? r2(th / nth) : null, viento: ema(e.w), vientoSesgo: sesgo(e.w), lluvia: ll.n ? ll : null };
}

(async () => {
  let previo = {}; try { previo = JSON.parse(fs.readFileSync(SALIDA, 'utf8')); } catch (e) { /* primera vez */ }
  const atras = +process.argv[2] || (previo.estaciones ? 14 : 60);
  const hoy = fechaLocal(Date.now()), hasta = sumarDias(hoy, -1), desde = sumarDias(hoy, -atras);
  const fechas = []; for (let f = desde; f <= hasta; f = sumarDias(f, 1)) fechas.push(f);
  const { out: med, faltan } = await medicionesSMN(fechas);
  const salida = { actualizado: new Date().toISOString(), plazo: 'pronóstico emitido un día antes', estaciones: [], sinArchivoSMN: faltan.length };
  for (const e of ESTACIONES) {
    const ant = ((previo.estaciones || []).find(x => x.clave === e.clave) || {}).dias || {}, dias = Object.assign({}, ant);
    const pron = await pronostico(e, desde, hasta);
    let metar = null; if (e.metar) { try { metar = await lluviaMetar(e.metar, desde, hasta); } catch (er) { metar = null; } }
    fechas.forEach(f => {
      const o = (med[e.clave] || {})[f], p = pron[f]; if (!o || !p) return;
      const ho = Object.keys(o), hp = Object.keys(p); if (ho.length < MIN_HORAS || hp.length < MIN_HORAS) return;
      let th = 0, n = 0; ho.forEach(h => { if (p[h]) { th += Math.abs(p[h].t - o[h].t); n++; } });
      const max = (x, k) => Math.max(...Object.values(x).map(v => v[k]).filter(v => v != null)), min = (x, k) => Math.min(...Object.values(x).map(v => v[k]));
      const d = { tx: [r2(max(p, 't')), max(o, 't')], tn: [r2(min(p, 't')), min(o, 't')], w: [r2(max(p, 'w')), max(o, 'w')], th: [r2(th), n] };
      const m = metar && metar[f];
      if (m && m.n >= MIN_HORAS) d.ll = [Object.values(p).reduce((a, v) => a + (v.p || 0), 0) >= LLUVIA_MM, m.lluvia];
      dias[f] = d;
    });
    const todas = Object.keys(dias).sort().slice(-GUARDAR_DIAS), ult = todas[todas.length - 1], limpio = {};
    todas.forEach(f => { limpio[f] = dias[f]; });
    const ventana = n => ult ? todas.filter(f => f > sumarDias(ult, -n)) : [];
    salida.estaciones.push({ clave: e.clave, nombre: e.nombre, lat: e.lat, lon: e.lon, ultimoDia: ult || null,
      resumen: { d7: resumen(limpio, ventana(7)), d30: resumen(limpio, ventana(30)), todo: resumen(limpio, todas) }, dias: limpio });
    await espera(1500);
  }
  fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
  fs.writeFileSync(SALIDA, JSON.stringify(salida) + '\n');
  console.log(JSON.stringify(salida.estaciones.map(x => ({ estacion: x.nombre, ultimoDia: x.ultimoDia, resumen: x.resumen })), null, 1), 'días sin archivo del SMN:', faltan.join(' ') || 'ninguno');
})().catch(e => { console.error(e); process.exit(1); });
