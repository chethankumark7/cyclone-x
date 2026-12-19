import os, time, tempfile, unittest, asyncio
from unittest.mock import patch, AsyncMock
from pathlib import Path
from datetime import datetime,timedelta
from fastapi.testclient import TestClient
from app.main import app
from app.providers import genesis,registry
from app.services import ibtracs,meteo,net
from app.categories import wind_to_category,kt_to_kmh,kmh_to_kt
from app.config import STAT_MODEL_PATH

class Tests(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(app)
    def test_api(self):
        self.assertEqual(self.client.get('/health').json()['status'],'ok')
        self.assertEqual(self.client.get('/weather?lat=91&lon=0').status_code,422)
        self.assertEqual(self.client.get('/weather/grid?lat_min=5&lat_max=4&lon_min=2&lon_max=4').status_code,422)
        self.assertEqual(self.client.get('/satellite/global?kind=bad').status_code,422)
    def test_provider(self):
        self.assertTrue(STAT_MODEL_PATH.exists())
        r=self.client.get('/providers').json()
        self.assertTrue(r['model_loaded'],r.get('model_load_error'))
        self.assertTrue({'genesis','track','intensity'}<=r['tasks'].keys())
    def test_crossing(self):
        rows=[dict(time=datetime(2024,1,1)+timedelta(hours=i*12),wind_kt=w) for i,w in enumerate([25,40,30])]
        verify=lambda:genesis._validation(rows,0,threshold=34,hours=24)
        self.assertTrue(verify()['developed'])
        rows[1]['wind_kt']=33
        self.assertFalse(verify()['developed'])
        rows[1]['wind_kt']=None
        self.assertFalse(verify()['available'])
    def test_bands(self):
        for w,code in zip([16,17,28,34,48,64,90,120],['disturbance','depression','deep_depression','tropical_storm','severe','very_severe','extreme','super']):
            self.assertEqual(wind_to_category(w,'NI','NEWDELHI_WIND')['code'],code)
        self.assertIn('Category 5',wind_to_category(137,'NA','USA_WIND')['label'])
        self.assertNotIn('hurricane',wind_to_category(137,'WP')['label'])
    def test_units(self):
        self.assertAlmostEqual(kt_to_kmh(1),1.852)
        self.assertAlmostEqual(kmh_to_kt(18.52),10)
        self.assertAlmostEqual(meteo._wind_vector(36,270)[0],10)
    def test_weather(self):
        data={'current':{'surface_pressure':950,'pressure_msl':1011,'visibility':9000,'wind_gusts_10m':12,'time':'2025-01-01T01:00'}}
        with patch.object(meteo,'fetch_json',new=AsyncMock(side_effect=[net.Fetched(data,False,'now'),net.UpstreamError('marine','offline')])):
            r=self.client.get('/weather?lat=15&lon=85&ocean=true').json()
            p={x['key']:x for x in r['parameters']}
            self.assertEqual(p['visibility']['value'],9)
            self.assertEqual(p['pressure_msl']['value'],1011)
            self.assertEqual(p['surface_pressure']['value'],950)
            self.assertIsNone(p['wave_height']['value'])
            self.assertFalse(p['sea_surface_temperature']['available'])
    def test_error(self):
        with patch.object(meteo,'fetch_json',new=AsyncMock(side_effect=net.UpstreamError('test','offline'))):
            self.assertEqual(self.client.get('/weather?lat=0&lon=1').status_code,502)
    def test_freshness(self):
        with tempfile.TemporaryDirectory() as td,patch.object(ibtracs,'IBTRACS_CSV',Path(td)/'x.csv'),patch.object(ibtracs,'_retry',0):
            p=ibtracs.IBTRACS_CSV
            p.write_bytes(b'x'*1000002)
            self.assertFalse(ibtracs.archive_info()['stale'])
            os.utime(p,(1,1))
            with patch.object(ibtracs,'fetch_text',new=AsyncMock(side_effect=OSError())):
                asyncio.run(ibtracs.ensure_cache())
                self.assertTrue(ibtracs.archive_info()['stale'])
    def test_ir(self):
        for b,expected in [(b'bad','invalid_input'),(Path('data/samples/ir_nrl_invest96e_2021.png').read_bytes(),'ok')]:
            start=time.perf_counter()
            r=self.client.post('/lab/analyze',files={'file':('input.png',b,'image/png')}).json()
            self.assertEqual(r['observation']['status'],expected)
            if expected=='ok':
                print('IR request ms',round(1000*(time.perf_counter()-start)))
                self.assertGreater(r['observation']['wind_kt'],0)
                self.assertIsNone(r['identification']['confidence'])
        self.assertEqual(self.client.post('/lab/analyze',files={'file':('big',bytes(8388609))}).status_code,413)
    def test_predictions(self):
        rows=[dict(lat=12+i*.1,lon=88-i*.1,basin='NI',wind_kt=20+i,pressure_hpa=1004-i,nature='TS',time=datetime(2024,1,1)+timedelta(hours=i*3)) for i in range(26)]
        preds=registry.analyze_track_point(rows,8)['predictions']
        self.assertTrue(0<=preds['genesis']['probability']<=1)
        self.assertEqual([h['hours'] for h in preds['track']['horizons']],[24,48])
        for h in preds['track']['horizons']:
            self.assertTrue(abs(h['lat'])<=90 and abs(h['lon'])<=180)
        self.assertTrue(all(h['wind_kt']>=0 for h in preds['intensity']['horizons']))


    def test_active_motion_filter(self):
        fixes=[dict(lat=12+i,lon=78+i,time=f"2025-01-02T{12*i:02}:00:00Z",kind="observed") for i in range(2)]
        fixes.append(dict(lat=21,lon=90,time="2025-01-03T00:00:00Z",kind="forecast"))
        result=registry.advisory_track(fixes)
        self.assertTrue(result["available"])
        self.assertEqual(result["current"]["lat"],13)
        self.assertFalse(registry.advisory_track([])["available"])
    def test_jma(self):
        self.assertEqual(wind_to_category(105,"WP","TOKYO_WIND")["label"],"Violent typhoon")
    def test_vorticity(self):
        points=[dict(wind_kmh=36,wind_direction_deg=180,lat=1-i,lon=j) for i in range(3) for j in range(3)]
        self.assertEqual(meteo.vorticity(points,3,3),0)
        points[5]["wind_kmh"]=72
        self.assertAlmostEqual(meteo.vorticity(points,3,3),10/222390,8)
        points[5]["wind_kmh"]=None
        self.assertIsNone(meteo.vorticity(points,3,3))
    def test_cooldown(self):
        from types import SimpleNamespace
        source="test cooldown"
        request=AsyncMock(return_value=SimpleNamespace(status_code=429,headers={"Retry-After":"60"}))
        with patch.object(net,"_get_client",return_value=SimpleNamespace(get=request)):
            for i in range(2):
                with self.assertRaises(net.UpstreamError):
                    asyncio.run(net.fetch("https://example.invalid",source=source,ttl=5))
            self.assertEqual(request.call_count,1)
    def test_gdacs_payload(self):
        from app.services import gdacs
        with patch.object(gdacs,"fetch_json",new=AsyncMock(return_value=net.Fetched({"error":"offline"},False,"now"))):
            self.assertEqual(self.client.get("/cyclones/active").status_code,502)
