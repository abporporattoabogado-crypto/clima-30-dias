# Baja del archivo abierto del SMN (AWS) las horas 27 a 50 del ciclo de las 00 UTC de cada día y guarda el punto de grilla más cercano al aeropuerto de Córdoba.
import subprocess,os,sys,csv,datetime as dt,multiprocessing as mp
import netCDF4 as nc
Y,X=726,518  # celda a 0,9 km del aeropuerto (lat -31.3299, lon -64.2013), ubicada con las grillas lat/lon del propio archivo
INI,FIN=dt.date(2026,11,6),dt.date(2026,12,5); LEADS=range(27,51)
def uno(a):
    c,l=a; f=f'tmp_{c:%Y%m%d}_{l:03d}.nc'
    u=f'https://smn-ar-wrf.s3.amazonaws.com/DATA/WRF/DET/{c:%Y/%m/%d}/00/WRFDETAR_01H_{c:%Y%m%d}_00_{l:03d}.nc'
    for k in range(3):
        r=subprocess.run(['curl','-sS','-f','-m','180','-o',f,u],capture_output=True)
        if r.returncode==0: break
    else: return (str(c),l,None,None,None,None,None,'descarga:'+r.stderr.decode()[:60])
    try:
        d=nc.Dataset(f); t=nc.num2date(d['time'][0],d['time'].units)
        fila=(str(c),l,t.strftime('%Y-%m-%d %H:%M'),float(d['T2'][0,Y,X]),float(d['magViento10'][0,Y,X])*3.6,float(d['PP'][0,Y,X]),float(d['HR2'][0,Y,X]),'')
        d.close()
    except Exception as e: fila=(str(c),l,None,None,None,None,None,'lectura:'+str(e)[:60])
    finally:
        if os.path.exists(f): os.remove(f)
    return fila
if __name__=='__main__':
    hechos=set()
    if os.path.exists('wrf_saco.csv'):
        hechos={(r[0],int(r[1])) for r in csv.reader(open('wrf_saco.csv')) if r and r[0]!='ciclo' and r[7]==''}
    tareas=[(INI+dt.timedelta(days=i),l) for i in range((FIN-INI).days+1) for l in LEADS]
    tareas=[t for t in tareas if (str(t[0]),t[1]) not in hechos]; print('pendientes',len(tareas),flush=True)
    nuevo=not os.path.exists('wrf_saco.csv')
    with open('wrf_saco.csv','a',newline='') as fh, mp.Pool(int(sys.argv[1]) if len(sys.argv)>1 else 6) as p:
        w=csv.writer(fh)
        if nuevo: w.writerow(['ciclo','plazo_h','valido_utc','t2_c','viento_kmh','pp_mm','hr2','error'])
        for n,fila in enumerate(p.imap_unordered(uno,tareas),1):
            w.writerow(fila); fh.flush()
            if n%24==0: print(n,'de',len(tareas),dt.datetime.now().strftime('%H:%M:%S'),flush=True)
    print('FIN',flush=True)
