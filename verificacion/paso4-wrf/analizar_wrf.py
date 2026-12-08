import json,csv,collections,datetime as dt,sys
# observaciones (METAR SACO, hora local)
dias=collections.defaultdict(lambda:{'t':[],'w':[],'rain':False}); obsh={}
for r in csv.DictReader(open('../../obs.csv')):
    d=r['valid'][:10]; o=dias[d]
    if r['tmpc']!='M':
        o['t'].append(float(r['tmpc']))
        if r['valid'][14:16]=='00': obsh[r['valid'][:13]]=(float(r['tmpc']), float(r['sknt'])*1.852 if r['sknt']!='M' else None)
    if r['sknt']!='M': o['w'].append(float(r['sknt'])*1.852)
    if r['wxcodes']!='M':
        for c in r['wxcodes'].split():
            if not c.startswith('VC') and any(x in c for x in ('RA','DZ','GR','GS','SH')): o['rain']=True
obs={d:{'tx':max(o['t']),'tn':min(o['t']),'w':max(o['w']) if o['w'] else None,'rain':o['rain']} for d,o in dias.items() if len(o['t'])>=20}
# WRF: ciclo 00 UTC del día anterior, plazos 27 a 50 h -> día local completo
W=collections.defaultdict(dict); err=0
for r in csv.DictReader(open('wrf_saco.csv')):
    if r['error']: err+=1; continue
    loc=dt.datetime.strptime(r['valido_utc'],'%Y-%m-%d %H:%M')-dt.timedelta(hours=3)
    W[loc.strftime('%Y-%m-%d')][loc.hour]=(float(r['t2_c']),float(r['viento_kmh']),float(r['pp_mm']))
print('archivos con error:',err)
H={}  # H[modelo][fecha][hora]=(t,w,p)
H['WRF-SMN 4 km']={d:h for d,h in W.items() if len(h)>=20}
fechas=sorted(d for d in H['WRF-SMN 4 km'] if d in obs); print('días comparados:',len(fechas),fechas[0],'a',fechas[-1],'| con lluvia observada:',sum(obs[d]['rain'] for d in fechas))
for m,nom in (('best_match','best_match (modelo único anterior)'),('ecmwf_ifs','ECMWF IFS'),('icon_seamless','ICON'),('gem_seamless','GEM'),('gfs_seamless','GFS')):
    h=json.load(open(f'../../pron_{m}.json')); o=collections.defaultdict(dict)
    for i,t in enumerate(h['time']):
        v=[h[k+'_previous_day1'][i] for k in ('temperature_2m','wind_speed_10m','precipitation')]
        if None not in v: o[t[:10]][int(t[11:13])]=tuple(v)
    H[nom]={d:x for d,x in o.items() if len(x)>=20}
def comb(noms):
    out={}
    for d in fechas:
        hs={}
        for hr in range(24):
            v=[H[n][d][hr] for n in noms if d in H[n] and hr in H[n][d]]
            if len(v)==len(noms): hs[hr]=tuple(sum(x[k] for x in v)/len(v) for k in range(3))
        if len(hs)>=20: out[d]=hs
    return out
H['App hoy: ECMWF+ICON+GEM']=comb(['ECMWF IFS','ICON','GEM'])
H['App + WRF (4 modelos)']=comb(['ECMWF IFS','ICON','GEM','WRF-SMN 4 km'])
H['WRF + ECMWF (2 modelos)']=comb(['ECMWF IFS','WRF-SMN 4 km'])
mae=lambda v:sum(abs(x) for x in v)/len(v); bias=lambda v:sum(v)/len(v)
print(f"\n{'pronóstico a 1 día':38s} n  Tmáx EMA/sesgo  Tmín EMA/sesgo  Viento EMA/sesgo  T horaria EMA  Lluvia: aciertos/falsas/CSI")
res={}
for n,P in H.items():
    e={'tx':[],'tn':[],'w':[],'th':[]}; a=b=c=0
    for d in fechas:
        if d not in P: continue
        hs=P[d]; o=obs[d]
        e['tx'].append(max(x[0] for x in hs.values())-o['tx']); e['tn'].append(min(x[0] for x in hs.values())-o['tn'])
        if o['w'] is not None: e['w'].append(max(x[1] for x in hs.values())-o['w'])
        for hr,x in hs.items():
            k=f'{d} {hr:02d}'
            if k in obsh: e['th'].append(x[0]-obsh[k][0])
        f=sum(x[2] for x in hs.values())>=1
        if f and o['rain']: a+=1
        elif f: b+=1
        elif o['rain']: c+=1
    res[n]=dict(n=len(e['tx']),tx=mae(e['tx']),txb=bias(e['tx']),tn=mae(e['tn']),tnb=bias(e['tn']),w=mae(e['w']),wb=bias(e['w']),th=mae(e['th']),pod=a/(a+c) if a+c else None,far=b/(a+b) if a+b else None,csi=a/(a+b+c) if a+b+c else None,abc=(a,b,c))
    r=res[n]; print(f"{n:38s}{r['n']:3d}  {r['tx']:4.2f} / {r['txb']:+5.2f}   {r['tn']:4.2f} / {r['tnb']:+5.2f}   {r['w']:5.1f} / {r['wb']:+5.1f}     {r['th']:4.2f}        {a}/{a+c} ({100*r['pod']:.0f} %), {b} falsas ({100*r['far']:.0f} %), CSI {r['csi']:.2f}")
json.dump(res,open('resultados_wrf.json','w'),indent=1)
