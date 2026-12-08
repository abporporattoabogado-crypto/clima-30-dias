import json, urllib.request, time, os, sys
MOD=['best_match','ecmwf_ifs025','ecmwf_ifs','ecmwf_aifs025_single','gfs_seamless','icon_seamless','gem_seamless','meteofrance_seamless','ukmo_seamless','jma_seamless','cma_grapes_global']
LEADS=[1,2,3,5,7]; VARS=['temperature_2m','precipitation','wind_speed_10m']
TRAMOS=[('2026-08-09','2026-09-17'),('2026-09-18','2026-10-27'),('2026-10-28','2026-12-06')]
hv=','.join([v for v in VARS]+[f'{v}_previous_day{l}' for v in VARS for l in LEADS])
def traer(u,n=4):
    for i in range(n):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'clima30-verificacion'}),timeout=90))
        except urllib.error.HTTPError as e:
            msg=e.read()[:200]; print('   HTTP',e.code,msg); 
            if e.code in (400,): return {'error':str(msg)}
        except Exception as e: print('   ',type(e).__name__,str(e)[:80])
        time.sleep(4+i*6)
    return None
for m in MOD:
    f=f'pron_{m}.json'
    if os.path.exists(f): print(m,'ya está'); continue
    partes=[]
    for a,b in TRAMOS:
        u=f'https://previous-runs-api.open-meteo.com/v1/forecast?latitude=-31.3236&longitude=-64.2080&timezone=auto&wind_speed_unit=kmh&start_date={a}&end_date={b}&hourly={hv}&models={m}'
        j=traer(u); 
        if not j or 'hourly' not in j: partes=None; print(m,'FALLÓ',a); break
        partes.append(j['hourly']); time.sleep(2)
    if partes:
        h={k:sum((p[k] for p in partes),[]) for k in partes[0]}
        json.dump(h,open(f,'w')); print(m,'ok',len(h['time']),'horas', {k:sum(x is not None for x in h[k]) for k in ('temperature_2m','temperature_2m_previous_day1','temperature_2m_previous_day7','precipitation_previous_day3')})
