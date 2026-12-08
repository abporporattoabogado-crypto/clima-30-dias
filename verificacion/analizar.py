import json, csv, glob, statistics as st, collections, sys
LEADS=[1,2,3,5,7]
# --- observaciones (aeropuerto de Córdoba, METAR)
dias=collections.defaultdict(lambda:{'t':[],'w':[],'rain':False,'ts':False,'gr':False})
for r in csv.DictReader(open('obs.csv')):
    d=r['valid'][:10]; o=dias[d]
    if r['tmpc']!='M': o['t'].append(float(r['tmpc']))
    if r['sknt']!='M': o['w'].append(float(r['sknt'])*1.852)
    if r['wxcodes']!='M':
        for c in r['wxcodes'].split():
            if c.startswith('VC'): continue
            if any(x in c for x in ('RA','DZ','GR','GS','SH')): o['rain']=True
            if 'TS' in c: o['ts']=True
            if 'GR' in c: o['gr']=True
obs={d:{'tx':max(o['t']),'tn':min(o['t']),'w':max(o['w']) if o['w'] else None,'rain':o['rain'],'ts':o['ts'],'gr':o['gr']} for d,o in dias.items() if len(o['t'])>=20}
fechas=sorted(obs); print('días con observación completa:',len(fechas),fechas[0],'a',fechas[-1])
print('días con lluvia observada:',sum(o['rain'] for o in obs.values()),'| con tormenta:',sum(o['ts'] for o in obs.values()),'| con granizo:',sum(o['gr'] for o in obs.values()), [d for d in fechas if obs[d]['gr']])
# --- pronósticos
def diario(h,suf):
    out=collections.defaultdict(lambda:{'t':[],'p':[],'w':[]})
    for i,t in enumerate(h['time']):
        d=t[:10]
        for k,v in (('t','temperature_2m'),('p','precipitation'),('w','wind_speed_10m')):
            x=h.get(v+suf,[None]*len(h['time']))[i]
            if x is not None: out[d][k].append(x)
    res={}
    for d,o in out.items():
        res[d]={'tx':max(o['t']) if len(o['t'])>=20 else None,'tn':min(o['t']) if len(o['t'])>=20 else None,'p':sum(o['p']) if len(o['p'])>=20 else None,'w':max(o['w']) if len(o['w'])>=20 else None}
    return res
P={}
for f in sorted(glob.glob('pron_*.json')):
    m=f[5:-5]; h=json.load(open(f)); P[m]={L:diario(h,f'_previous_day{L}') for L in LEADS}
modelos=list(P); print('modelos:',modelos)
def metricas(get):  # get(d,L) -> dict pronóstico o None
    filas={}
    for L in LEADS:
        e={'tx':[],'tn':[],'w':[]}; a=b=c=dd=0
        for d in fechas:
            p=get(d,L); o=obs[d]
            if not p: continue
            for k in ('tx','tn','w'):
                if p.get(k) is not None and o[k] is not None: e[k].append(p[k]-o[k])
            if p.get('p') is not None:
                f=p['p']>=1
                if f and o['rain']: a+=1
                elif f and not o['rain']: b+=1
                elif not f and o['rain']: c+=1
                else: dd+=1
        mae=lambda v: sum(abs(x) for x in v)/len(v) if v else float('nan')
        bias=lambda v: sum(v)/len(v) if v else float('nan')
        filas[L]={'n':len(e['tx']),'tx_mae':mae(e['tx']),'tx_bias':bias(e['tx']),'tn_mae':mae(e['tn']),'tn_bias':bias(e['tn']),'w_mae':mae(e['w']),'w_bias':bias(e['w']),
                  'pod':a/(a+c) if a+c else float('nan'),'far':b/(a+b) if a+b else float('nan'),'csi':a/(a+b+c) if a+b+c else float('nan'),'acc':(a+dd)/(a+b+c+dd) if a+b+c+dd else float('nan'),'nr':a+b+c+dd}
    return filas
R={m:metricas(lambda d,L,m=m:P[m][L].get(d)) for m in modelos}
# combinación simple de modelos (promedio)
def combo(lista):
    def get(d,L):
        ps=[P[m][L].get(d) for m in lista]; ps=[p for p in ps if p]
        if not ps: return None
        out={}
        for k in ('tx','tn','w','p'):
            v=[p[k] for p in ps if p.get(k) is not None]; out[k]=sum(v)/len(v) if v else None
        return out
    return get
grupos={'COMBO ecmwf+gfs+icon+gem':[m for m in ('ecmwf_ifs025','gfs_seamless','icon_seamless','gem_seamless') if m in P],'COMBO todos':[m for m in modelos if m!='best_match']}
for g,l in grupos.items(): R[g]=metricas(combo(l))
def tabla(titulo,clave,fmt='{:5.2f}'):
    print('\n'+titulo); print(f"{'modelo':28s}"+''.join(f'  día{L:<3d}' for L in LEADS))
    for m in sorted(R,key=lambda m:sum(R[m][L][clave] for L in (1,2,3))):
        print(f'{m:28s}'+''.join('  '+fmt.format(R[m][L][clave])+' ' for L in LEADS))
tabla('Tmáx: error medio absoluto (°C)','tx_mae'); tabla('Tmáx: sesgo (°C; negativo = pronostica de menos)','tx_bias','{:+5.2f}')
tabla('Tmín: error medio absoluto (°C)','tn_mae'); tabla('Tmín: sesgo (°C)','tn_bias','{:+5.2f}')
tabla('Viento máximo: error medio absoluto (km/h)','w_mae'); tabla('Viento máximo: sesgo (km/h)','w_bias','{:+5.1f}')
print('\nLluvia (día con 1 mm o más pronosticado vs. lluvia observada): aciertos de días lluviosos / falsas alarmas / índice CSI')
print(f"{'modelo':28s}"+''.join(f'   día{L:<10d}' for L in LEADS))
for m in sorted(R,key=lambda m:-sum(R[m][L]['csi'] for L in (1,2,3))):
    print(f'{m:28s}'+''.join(f"  {R[m][L]['pod']*100:3.0f}%/{R[m][L]['far']*100:3.0f}%/{R[m][L]['csi']:.2f}" for L in LEADS))
print('\ndías usados por modelo (día 1):',{m:R[m][1]['n'] for m in R})
# corrección de sesgo fuera de muestra: sesgo medido en la primera mitad, aplicado a la segunda
mit=fechas[len(fechas)//2]
for k,nom in (('tx','Tmáx'),('tn','Tmín'),('w','Viento máx')):
    print(f'\nCorrección de sesgo fuera de muestra, {nom} (sesgo medido antes de {mit}, evaluado después). Días 1, 2 y 3: sin corregir -> corregido')
    for m in list(P)+list(grupos):
        get=(lambda d,L,m=m:P[m][L].get(d)) if m in P else combo(grupos[m])
        fila=[]
        for L in (1,2,3):
            ent=[get(d,L)[k]-obs[d][k] for d in fechas if d<mit and get(d,L) and get(d,L).get(k) is not None and obs[d][k] is not None]
            pru=[get(d,L)[k]-obs[d][k] for d in fechas if d>=mit and get(d,L) and get(d,L).get(k) is not None and obs[d][k] is not None]
            if not ent or not pru: fila.append('   s/d'); continue
            b=sum(ent)/len(ent); fila.append(f"{sum(abs(x) for x in pru)/len(pru):5.2f}->{sum(abs(x-b) for x in pru)/len(pru):5.2f}")
        print(f'{m:28s}','  '.join(fila))
json.dump({m:{str(L):R[m][L] for L in LEADS} for m in R},open('resultados.json','w'),indent=1)
