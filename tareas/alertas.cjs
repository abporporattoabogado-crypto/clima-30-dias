/* Tarea automática: consulta los avisos oficiales del SMN y el pronóstico, guarda alertas.json
   y envía las notificaciones nuevas a los dispositivos suscriptos, respetando el horario de silencio. */
'use strict';
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
const leer = (f, def) => { try { return JSON.parse(fs.readFileSync(path.join(raiz, f), 'utf8')); } catch (e) { return def; } };
const guardar = (f, o) => fs.writeFileSync(path.join(raiz, f), JSON.stringify(o, null, 1) + '\n');
const { alertasPropias, calorNWS, combinar, LISTA_MODELOS } = require('../reglas.js');

const cfg = leer('config.json', {});
const estado = leer('estado.json', { notificados: {}, dispositivos: [] });
estado.notificados = estado.notificados || {}; estado.dispositivos = estado.dispositivos || [];
const previo = leer('alertas.json', {});
const diag = {};
const UA = 'clima-30-dias (app personal del clima; github.com/abporporattoabogado-crypto/clima-30-dias)';

async function traer(url, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms || 20000);
  try { const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); }
  finally { clearTimeout(t); }
}
/* Trae un aviso y la hora real en que el SMN publicó el archivo (cabecera Last-Modified). */
async function traerAviso(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try { const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return { xml: await r.text(), publicado: r.headers.get('last-modified') }; }
  finally { clearTimeout(t); }
}
/* El SMN escribe las horas de sus avisos en UTC pero las rotula como -03:00. Se detecta comparando la hora «sent»
   con la hora real de publicación del archivo y se corrige el desfase (en horas enteras) en la emisión y en el vencimiento. */
function corregirHoras(emitido, vence, publicado) {
  const e = Date.parse(emitido); if (!isFinite(e)) return [emitido, vence, 0];
  const p = Date.parse(publicado || '');
  let h = isFinite(p) ? Math.round((e - p) / 3600000) : (e > Date.now() + 10 * 60000 ? Math.ceil((e - Date.now()) / 3600000) : 0);
  if (h < 1 || h > 5) h = 0;
  const mover = s => { const x = Date.parse(s); return isFinite(x) ? new Date(x - h * 3600000).toISOString() : s; };
  return [mover(emitido), mover(vence), h];
}
const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const limpio = s => (s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/\s+/g, ' ').trim();
const etiqueta = (xml, n) => { const m = xml.match(new RegExp('<(?:cap:)?' + n + '>([\\s\\S]*?)</(?:cap:)?' + n + '>')); return m ? limpio(m[1]) : ''; };
const todas = (xml, n) => { const out = [], re = new RegExp('<(?:cap:)?' + n + '>([\\s\\S]*?)</(?:cap:)?' + n + '>', 'g'); let m; while ((m = re.exec(xml))) out.push(limpio(m[1])); return out; };
function dentro(lat, lon, poligono) { /* poligono: "lat,lon lat,lon ..." */
  const p = poligono.split(/\s+/).map(x => x.split(',').map(Number)).filter(x => x.length === 2 && isFinite(x[0]) && isFinite(x[1]));
  let d = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [yi, xi] = p[i], [yj, xj] = p[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) d = !d;
  }
  return d;
}
function nivelDe(titular, severidad) {
  const t = norm(titular);
  if (t.includes('ROJ')) return 3; if (t.includes('NARANJA')) return 2; if (t.includes('AMARILL')) return 1;
  return severidad === 'Extreme' ? 3 : severidad === 'Severe' ? 2 : 1;
}

/* Lee un canal RSS del SMN y devuelve todos los avisos vigentes del país, con sus zonas y polígonos. */
async function canal(url, tipo) {
  const rss = await traer(url);
  const enlaces = [...rss.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => etiqueta(m[1], 'link')).filter(u => /^https:\/\/ssl\.smn\.gob\.ar\//.test(u)).slice(0, 60);
  const out = [];
  for (const u of enlaces) {
    let xml, publicado; try { const r = await traerAviso(u); xml = r.xml; publicado = r.publicado; } catch (e) { continue; }
    const id = etiqueta(xml, 'identifier') || u;
    const bloques = xml.split(/<(?:cap:)?info>/).slice(1);
    bloques.forEach((b, i) => {
      const [emitido, vence, desfase] = corregirHoras(etiqueta(xml, 'sent'), etiqueta(b, 'expires'), publicado);
      if (desfase) diag.desfaseHorasSMN = desfase;
      if (vence && new Date(vence) < new Date()) return;
      const titular = etiqueta(b, 'headline') || etiqueta(b, 'event');
      out.push({ id: id + (bloques.length > 1 ? '#' + i : ''), tipo, nivel: nivelDe(titular, etiqueta(b, 'severity')), titular, instruccion: etiqueta(b, 'instruction'),
        emitido, vence, areas: todas(b, 'areaDesc').join(' ').trim(), poligonos: todas(b, 'polygon') });
    });
  }
  return out;
}
/* ¿El aviso alcanza al lugar? Por polígono; si el aviso no trae polígono, por provincia y departamento. */
function alcanza(a, l) {
  if (a.poligonos && a.poligonos.length) return a.poligonos.some(p => dentro(l.lat, l.lon, p));
  const sec = norm(a.areas).split(/\.\s*/).find(s => s.trim().startsWith(norm(l.provincia) + ':'));
  return !!sec && sec.split(':')[1].split(' - ').map(s => s.trim()).includes(norm(l.departamento));
}

async function pronostico(l) {
  const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + l.lat + '&longitude=' + l.lon + '&timezone=auto&wind_speed_unit=kmh&forecast_days=3&models=' + LISTA_MODELOS +
    '&hourly=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,uv_index,cape';
  const j = JSON.parse(await traer(u)), H = j.hourly, ahora = new Date(Date.now() + (j.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 13);
  const g = (k, i, modo) => combinar(H, k, i, modo);
  const all = H.time.map((t, i) => ({ t, temp: g('temperature_2m', i), calor: calorNWS(g('temperature_2m', i), g('relative_humidity_2m', i)), mm: g('precipitation', i),
    code: g('weather_code', i, 'med'), wind: g('wind_speed_10m', i), gust: g('wind_gusts_10m', i), uv: g('uv_index', i), cape: g('cape', i) }));
  return alertasPropias(all.filter(o => o.temp != null && o.t.slice(0, 13) >= ahora));
}

/* Mediciones por hora de las estaciones del SMN: datos abiertos, «Estado del tiempo presente» (un archivo por día, con el último registro de cada estación).
   Línea: Estación;08-diciembre-2026;02:00;Cubierto;10 km;19.8;No se calcula; 81;Noroeste  7;962.6 /   — la hora es la oficial argentina (UTC-3). */
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function leerMedido(txt, estaciones) {
  const out = [];
  txt.split(/\r?\n/).forEach(linea => {
    const f = linea.split(';'); if (f.length < 10) return;
    const e = estaciones.find(x => norm(x.archivo) === norm(f[0].trim())); if (!e) return;
    const d = f[1].trim().toLowerCase().split('-'), mes = MESES.indexOf(d[1]), hm = f[2].trim();
    if (d.length !== 3 || mes < 0 || !/^\d{1,2}:\d{2}$/.test(hm)) return;
    const hora = new Date(d[2] + '-' + String(mes + 1).padStart(2, '0') + '-' + d[0].padStart(2, '0') + 'T' + hm.padStart(5, '0') + ':00-03:00');
    if (isNaN(hora)) return;
    const num = x => { const n = parseFloat(String(x).replace(',', '.')); return isNaN(n) ? null : n; };
    const v = f[8].trim().replace(/\s+/g, ' '), mv = v.match(/^(.*?)\s*(\d+(?:[.,]\d+)?)$/);
    out.push({ estacion: e.nombre, lat: e.lat, lon: e.lon, hora: hora.toISOString(), estado: f[3].trim(), visibilidad: f[4].trim(), temp: num(f[5]), sensacion: num(f[6]), humedad: num(f[7]),
      viento: mv ? num(mv[2]) : (/calma/i.test(v) ? 0 : null), direccion: mv ? mv[1].trim() : (/calma/i.test(v) ? 'Calma' : v), presion: num(f[9]) });
  });
  return out;
}
async function medidoSMN() {
  const ests = cfg.estacionesSMN || []; if (!ests.length) return null;
  const fecha = ms => new Intl.DateTimeFormat('en-CA', { timeZone: cfg.zona || 'America/Argentina/Cordoba' }).format(new Date(ms)).replace(/-/g, '');
  for (const dia of [fecha(Date.now()), fecha(Date.now() - 86400000)]) { /* pasada la medianoche el archivo del día puede no estar todavía */
    const c = new AbortController(), t = setTimeout(() => c.abort(), 20000);
    try {
      const r = await fetch('https://ssl.smn.gob.ar/dpd/descarga_opendata.php?file=observaciones/tiepre' + dia + '.txt', { headers: { 'User-Agent': UA }, signal: c.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = Buffer.from(await r.arrayBuffer()); let txt;
      try { txt = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { txt = new TextDecoder('latin1').decode(b); }
      const m = leerMedido(txt, ests); if (m.length) return m;
    } finally { clearTimeout(t); }
  }
  return [];
}

function horaLocal() { /* 'HH:MM' en la zona configurada */
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: cfg.zona || 'America/Argentina/Cordoba', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  return p.slice(0, 5);
}
function enSilencio() {
  const s = cfg.silencio; if (!s) return false;
  const h = horaLocal();
  return s.desde > s.hasta ? (h >= s.desde || h < s.hasta) : (h >= s.desde && h < s.hasta);
}
const hhmm = iso => { try { return new Intl.DateTimeFormat('es-AR', { timeZone: cfg.zona, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)); } catch (e) { return ''; } };

async function enviar(mensajes) {
  const subs = leer('suscripciones.json', []);
  const res = { dispositivos: subs.length, clave: !!process.env.VAPID_PRIVADA, enviadas: 0, errores: [] };
  if (!subs.length || !res.clave) return res;
  let wp; try { wp = require('web-push'); } catch (e) { res.errores.push('falta la biblioteca web-push'); return res; }
  try { wp.setVapidDetails(cfg.contacto, cfg.vapidPublica, process.env.VAPID_PRIVADA.trim()); } catch (e) { res.errores.push('clave inválida: ' + e.message); return res; }
  const vivos = [];
  for (const s of subs) {
    const firma = s.endpoint.slice(-24), nuevo = !estado.dispositivos.includes(firma);
    const cola = (nuevo ? [{ title: 'Clima 30 días', body: 'Notificaciones activadas en este dispositivo.', tag: 'alta' }] : []).concat(mensajes);
    let ok = true;
    for (const m of cola) {
      try { await wp.sendNotification(s, JSON.stringify(m), { TTL: 3 * 3600, urgency: 'high' }); res.enviadas++; }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) { ok = false; res.errores.push('suscripción vencida, se quitó'); break; } res.errores.push('envío: ' + (e.statusCode || '') + ' ' + String(e.body || e.message).slice(0, 120)); }
    }
    if (ok) { vivos.push(s); if (nuevo) estado.dispositivos.push(firma); }
  }
  if (vivos.length !== subs.length) guardar('suscripciones.json', vivos);
  estado.dispositivos = estado.dispositivos.filter(f => vivos.some(s => s.endpoint.slice(-24) === f));
  return res;
}

const lista = xs => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1];

(async () => {
  const lugares = cfg.lugares || [];
  let oficiales = previo.oficiales || [], smnOk = true;
  try {
    const partes = await Promise.allSettled([canal('https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/rss_acpCAP.xml', 'aviso'), canal('https://ssl.smn.gob.ar/CAP/AR.php?formato=xml', 'alerta')]);
    diag.smnAvisos = partes[0].status === 'fulfilled' ? 'ok' : 'error: ' + partes[0].reason.message;
    diag.smnAlertas = partes[1].status === 'fulfilled' ? 'ok' : 'error: ' + partes[1].reason.message;
    if (partes.every(p => p.status === 'rejected')) smnOk = false;
    else oficiales = partes.flatMap(p => p.status === 'fulfilled' ? p.value : []);
  } catch (e) { smnOk = false; diag.smn = 'error: ' + e.message; }
  oficiales = oficiales.filter(a => !a.vence || new Date(a.vence) > new Date());

  /* avisos propios por lugar fijo (solo para notificar; la app calcula los suyos para el lugar que se mira) */
  const propias = {}; diag.pronostico = 'ok';
  for (const l of lugares) { try { propias[l.nombre] = await pronostico(l); } catch (e) { propias[l.nombre] = []; diag.pronostico = 'error: ' + e.message; } }

  /* qué notificar: una sola vez por aviso y por lugar; si un aviso toca varios lugares, va en una sola notificación */
  const silencio = enSilencio(), grave = (cfg.silencio && cfg.silencio.exceptoOficialesDesdeNivel) || 99, grupos = new Map(), marcar = [];
  const sumar = (clave, lugar, armar) => { if (!grupos.has(clave)) grupos.set(clave, { lugares: [], armar }); grupos.get(clave).lugares.push(lugar); };
  for (const l of lugares) {
    oficiales.filter(a => alcanza(a, l) && !estado.notificados[a.id + '@' + l.nombre] && (!silencio || a.nivel >= grave)).forEach(a => {
      marcar.push(a.id + '@' + l.nombre);
      sumar(a.id, l.nombre, ls => ({ title: 'SMN · ' + lista(ls) + ': ' + a.titular.toLowerCase(), body: a.vence ? 'Vence a las ' + hhmm(a.vence) + '.' : '', tag: a.id }));
    });
    if (!silencio) (propias[l.nombre] || []).filter(a => !(cfg.sinNotificar || []).includes(a.tipo) && !estado.notificados[a.id + '@' + l.nombre]).forEach(a => {
      marcar.push(a.id + '@' + l.nombre);
      sumar(a.id, l.nombre, ls => ({ title: 'Aviso propio · ' + lista(ls) + ': ' + a.titulo.toLowerCase(), body: a.detalle, tag: a.id }));
    });
  }
  const mensajes = [...grupos.values()].map(g => g.armar(g.lugares));
  const push = await enviar(mensajes);
  if (!(push.dispositivos && !push.clave)) marcar.forEach(k => { estado.notificados[k] = new Date().toISOString(); }); /* sin clave no se envió nada: se reintenta */
  const limite = Date.now() - 4 * 86400000;
  for (const k in estado.notificados) if (new Date(estado.notificados[k]).getTime() < limite) delete estado.notificados[k];

  /* mediciones del SMN para las estaciones configuradas; si falla la lectura quedan las anteriores, con su hora */
  let medido = previo.medido || [];
  try { const m = await medidoSMN(); if (m && m.length) medido = m; diag.medido = m ? (m.length ? 'ok' : 'sin datos') : 'sin estaciones'; } catch (e) { diag.medido = 'error: ' + e.message; }

  const enLugares = {}; lugares.forEach(l => { enLugares[l.nombre] = oficiales.filter(a => alcanza(a, l)).map(a => a.id); });
  const nuevo = { lugares: lugares.map(l => l.nombre), oficiales, smnOk, enLugares, medido, notificaciones: { dispositivos: push.dispositivos, clave: push.clave, registrados: estado.dispositivos },
    diagnostico: Object.assign(diag, { avisosPropios: Object.fromEntries(Object.entries(propias).map(([k, v]) => [k, v.map(a => a.id)])), envios: push.enviadas, erroresEnvio: push.errores }) };
  const firma = o => JSON.stringify({ o: o.oficiales, s: o.smnOk, n: o.notificaciones, d: o.diagnostico, m: o.medido });
  const viejo = cfg.medirCorridas || (previo.actualizado ? Date.now() - new Date(previo.actualizado).getTime() > 55 * 60000 : true);
  if (cfg.medirCorridas) { estado.corridas = (estado.corridas || []).concat([[new Date().toISOString(), process.env.EVENTO || '']]).slice(-600); } /* registro para medir la regularidad del reloj de GitHub */
  if (viejo || firma(nuevo) !== firma(previo)) guardar('alertas.json', Object.assign({ actualizado: new Date().toISOString() }, nuevo));
  guardar('estado.json', estado);
  console.log(JSON.stringify({ oficiales: oficiales.length, enLugares, silencio, mensajes: mensajes.map(m => m.title), push, diag }));
})().catch(e => { console.error(e); process.exit(1); });
module.exports = { leerMedido };
