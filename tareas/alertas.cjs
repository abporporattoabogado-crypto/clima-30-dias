/* Tarea automática: consulta los avisos oficiales del SMN y el pronóstico, guarda alertas.json
   y envía las notificaciones nuevas a los dispositivos suscriptos, respetando el horario de silencio. */
'use strict';
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
const leer = (f, def) => { try { return JSON.parse(fs.readFileSync(path.join(raiz, f), 'utf8')); } catch (e) { return def; } };
const guardar = (f, o) => fs.writeFileSync(path.join(raiz, f), JSON.stringify(o, null, 1) + '\n');
const { alertasPropias, calorNWS } = require('../reglas.js');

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

/* Lee un canal RSS del SMN y devuelve los avisos vigentes que tocan la provincia configurada. */
async function canal(url, tipo) {
  const rss = await traer(url);
  const enlaces = [...rss.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => etiqueta(m[1], 'link')).filter(u => /^https:\/\/ssl\.smn\.gob\.ar\//.test(u)).slice(0, 40);
  const out = [], prov = norm(cfg.provincia), depto = norm(cfg.departamento);
  for (const u of enlaces) {
    let xml; try { xml = await traer(u, 15000); } catch (e) { continue; }
    const id = etiqueta(xml, 'identifier') || u, emitido = etiqueta(xml, 'sent');
    const bloques = xml.split(/<(?:cap:)?info>/).slice(1);
    bloques.forEach((b, i) => {
      const vence = etiqueta(b, 'expires');
      if (vence && new Date(vence) < new Date()) return;
      const areas = todas(b, 'areaDesc').join(' '), seccion = norm(areas).split(/\.\s*/).find(s => s.trim().startsWith(prov + ':'));
      const enPoligono = todas(b, 'polygon').some(p => dentro(cfg.lat, cfg.lon, p));
      if (!seccion && !enPoligono) return;
      const deptos = seccion ? seccion.split(':')[1].split(' - ').map(s => s.trim()).filter(Boolean) : [];
      const titular = etiqueta(b, 'headline') || etiqueta(b, 'event');
      out.push({ id: id + (bloques.length > 1 ? '#' + i : ''), tipo, nivel: nivelDe(titular, etiqueta(b, 'severity')), titular, descripcion: etiqueta(b, 'description'),
        instruccion: etiqueta(b, 'instruction'), emitido, vence, zonas: deptos.join(', '), aqui: enPoligono || deptos.includes(depto), enlace: 'https://www.smn.gob.ar/alertas' });
    });
  }
  return out;
}

async function pronostico() {
  const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + cfg.lat + '&longitude=' + cfg.lon + '&timezone=auto&wind_speed_unit=kmh&forecast_days=3' +
    '&hourly=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,uv_index,cape';
  const j = JSON.parse(await traer(u)), H = j.hourly, ahora = new Date(Date.now() + (j.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 13);
  const g = (k, i) => H[k] ? H[k][i] : null;
  const all = H.time.map((t, i) => ({ t, temp: g('temperature_2m', i), calor: calorNWS(g('temperature_2m', i), g('relative_humidity_2m', i)), mm: g('precipitation', i),
    code: g('weather_code', i), wind: g('wind_speed_10m', i), gust: g('wind_gusts_10m', i), uv: g('uv_index', i), cape: g('cape', i) }));
  return alertasPropias(all.filter(o => o.t.slice(0, 13) >= ahora));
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

(async () => {
  let oficiales = previo.oficiales || [], propias = [], smnOk = true;
  try {
    const partes = await Promise.allSettled([canal('https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/rss_acpCAP.xml', 'aviso'), canal('https://ssl.smn.gob.ar/CAP/AR.php?formato=xml', 'alerta')]);
    diag.smnAvisos = partes[0].status === 'fulfilled' ? 'ok' : 'error: ' + partes[0].reason.message;
    diag.smnAlertas = partes[1].status === 'fulfilled' ? 'ok' : 'error: ' + partes[1].reason.message;
    if (partes.every(p => p.status === 'rejected')) smnOk = false;
    else oficiales = partes.flatMap(p => p.status === 'fulfilled' ? p.value : []);
  } catch (e) { smnOk = false; diag.smn = 'error: ' + e.message; }
  oficiales = oficiales.filter(a => !a.vence || new Date(a.vence) > new Date());
  try { propias = await pronostico(); diag.pronostico = 'ok'; } catch (e) { diag.pronostico = 'error: ' + e.message; }

  /* qué notificar: avisos oficiales que tocan la ubicación y avisos propios, una sola vez cada uno */
  const silencio = enSilencio(), mensajes = [];
  const grave = (cfg.silencio && cfg.silencio.exceptoOficialesDesdeNivel) || 99; /* en silencio solo suenan las oficiales de este nivel o más (2 = naranja, 3 = roja) */
  {
    oficiales.filter(a => a.aqui && !estado.notificados[a.id] && (!silencio || a.nivel >= grave)).forEach(a => {
      mensajes.push({ title: 'SMN: ' + a.titular.charAt(0) + a.titular.slice(1).toLowerCase(), body: (a.zonas ? 'Zonas: ' + a.zonas.toLowerCase() + '. ' : '') + (a.vence ? 'Vence a las ' + hhmm(a.vence) + '.' : ''), tag: a.id });
      estado.notificados[a.id] = new Date().toISOString();
    });
    if (!silencio) propias.filter(a => !(cfg.sinNotificar || []).includes(a.tipo) && !estado.notificados[a.id]).forEach(a => {
      mensajes.push({ title: 'Aviso propio: ' + a.titulo, body: a.detalle, tag: a.id });
      estado.notificados[a.id] = new Date().toISOString();
    });
  }
  const push = await enviar(mensajes);
  if (push.dispositivos && !push.clave) mensajes.forEach(m => delete estado.notificados[m.tag]); /* sin clave no se envió nada: se reintenta */
  const limite = Date.now() - 4 * 86400000;
  for (const k in estado.notificados) if (new Date(estado.notificados[k]).getTime() < limite) delete estado.notificados[k];

  const nuevo = { lugar: cfg.lugar, oficiales, smnOk, propias, notificaciones: { dispositivos: push.dispositivos, clave: push.clave, registrados: estado.dispositivos }, diagnostico: Object.assign(diag, { envios: push.enviadas, erroresEnvio: push.errores }) };
  const firma = o => JSON.stringify({ o: o.oficiales, s: o.smnOk, p: o.propias, n: o.notificaciones, d: o.diagnostico });
  const viejo = previo.actualizado ? Date.now() - new Date(previo.actualizado).getTime() > 55 * 60000 : true;
  if (viejo || firma(nuevo) !== firma(previo)) guardar('alertas.json', Object.assign({ actualizado: new Date().toISOString() }, nuevo));
  guardar('estado.json', estado);
  console.log(JSON.stringify({ oficiales: oficiales.length, propias: propias.length, silencio, push, diag }));
})().catch(e => { console.error(e); process.exit(1); });
