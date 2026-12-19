import sys,os
sys.stdout.reconfigure(encoding="utf-8")
import httpx,concurrent.futures,time
def check(path):
    start=time.perf_counter()
    r=httpx.get(os.getenv('CX_TEST_ORIGIN','http://127.0.0.1:3000')+'/api/py/'+path,timeout=85)
    print(path,r.status_code,len(r.content),round(time.perf_counter()-start,2),flush=True)
    r.raise_for_status()
    if path.startswith('environment'):
        print('vorticity',r.json()['vorticity'])
        assert r.json()['vorticity'] is not None
    if path.startswith('weather?'):
        print([(p['key'],p['value'],p['unit']) for p in r.json()['parameters']])
    if path.startswith('weather/grid'):
        assert len(r.json()['points'])==48
        print('Available SST cells',sum(p['sst_c'] is not None for p in r.json()['points']))
    if path=='cyclones/active': print(len(r.json()['systems']),'active')
    if path.startswith('cyclones/historical?'):
        storms=r.json()['storms']
        sid=next((s['sid'] for s in storms if s['name']=='Remal'),storms[0]['sid'])
        a=check('cyclones/historical/'+sid).json()
        print(a['analysis']['analysis_point'],[(k,v['available']) for k,v in a['analysis']['predictions'].items()])
    if path.startswith('satellite'):assert r.content.startswith(b'\xff\xd8')
    return r
grid='weather/grid?lat_min=5&lat_max=23&lon_min=78&lon_max=99'
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    list(pool.map(check,['health','environment?lat=15&lon=88','environment?lat=18.7&lon=89.3&at=2024-05-25T12:00:00Z','cyclones/active','cyclones/historical?limit=1000','weather?lat=15&lon=88&ocean=true',grid,grid+'&marine=true','satellite/global','satellite/global?kind=infrared','satellite/crop?lat=15&lon=88','providers']))

