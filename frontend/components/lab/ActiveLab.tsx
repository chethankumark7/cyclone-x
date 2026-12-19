'use client'
import {useEffect,useState} from 'react'
import {apiGet,errorMessage} from '@/lib/api'
import type {ActiveListResponse,ActiveCycloneDetail,WeatherResponse} from '@/lib/types'
import type {GlobeCone,GlobePath} from '../GlobeView'
import WeatherPanel from '../WeatherPanel'
import CyclonePanel from '../CyclonePanel'
import StormPlayback from './StormPlayback'
function gdacsCones(detail: ActiveCycloneDetail): GlobeCone[] {
  const out: GlobeCone[] = [];
  let n = 0;
  for (const geom of detail.cones || []) {
    const g: any = geom;
    const addRing = (ring: any) => {
      if (Array.isArray(ring) && ring.length >= 4) {
        out.push({ id: `cone-${n++}`, ring: ring as [number, number][], color: 'rgba(251,191,36,0.13)', label: 'Official GDACS forecast cone' });
      }
    };
    if (g?.type === 'Polygon') addRing(g.coordinates?.[0]);
    if (g?.type === 'MultiPolygon') (g.coordinates || []).forEach((poly: any) => addRing(poly?.[0]));
  }
  return out;
}


export default function ActiveLab({id,pick}:{id:string,pick:(v:string)=>void}){
 const [list,systems]=useState<ActiveListResponse|null>(null)
 const [data,load]=useState<ActiveCycloneDetail|null>(null)
 const [wx,weather]=useState<WeatherResponse|null>(null)
 const [message,error]=useState(''),[wxError,warn]=useState('')
 const [retry,update]=useState(0)
 useEffect(()=>{apiGet<ActiveListResponse>('/cyclones/active').then(systems).catch(e=>error(errorMessage(e)))},[retry])
 useEffect(()=>{
   load(null);weather(null);warn('')
   if(!id)return
   error('')
   const c=new AbortController()
   apiGet<ActiveCycloneDetail>('/cyclones/active/'+encodeURIComponent(id),c.signal).then(d=>{
    if(c.signal.aborted)return
    load(d)
    apiGet<WeatherResponse>('/weather?ocean=true&lat='+d.current.lat+'&lon='+d.current.lon+'&name='+encodeURIComponent(d.name),c.signal).then(weather).catch(e=>{if(!c.signal.aborted)warn(errorMessage(e))})
   }).catch(e=>{if(!c.signal.aborted)error(errorMessage(e))})
   return ()=>c.abort()
 },[id,retry])
 const paths:GlobePath[]=data?[data.observed_track,data.forecast_track].map((a,i)=>({id:String(i),points:a.map(f=>[f.lat,f.lon] as [number,number]),color:i?'#fbbf24':'#38bdf8'})):[]
 return <div className="space-y-3">
  <div className="feed-line">
   <strong>GDACS · active systems</strong>
   {list?.systems.map(s=><button key={s.id} className="btn" onClick={()=>pick(s.id)}>{s.name}</button>)}
   {list&&!list.systems.length?'No active cyclone reported':!list&&!message?'Checking advisories…':''}
   {id&&<button className="btn" onClick={()=>pick('')}>Return to Lab</button>}
   {message&&<button className="btn" onClick={()=>update(retry+1)}>{message} · Retry</button>}
  </div>
  {id&&!data&&!message&&<p>Retrieving advisory…</p>}
  {id&&data&&<><StormPlayback active={data} countries={[]} focus={{lat:data.current.lat,lng:data.current.lon,altitude:.5,token:1}} layers={{markers:[],paths:data.experimental_track?.available?[...paths,{id:'baseline',name:'Experimental motion baseline',color:'#f0abfc',points:[[data.experimental_track.current.lat,data.experimental_track.current.lon],...(data.experimental_track.horizons??[]).map(h=>[h.lat,h.lon] as [number,number])]}]:paths,cones:gdacsCones(data),overlayPoints:[]}}/>
  {data.experimental_track?.available?<div className="panel space-y-2 p-4 text-sm">
  <strong className="text-fuchsia-300">Experimental motion baseline · {data.experimental_track.current.valid_at}</strong>
  {data.experimental_track.horizons?.map(h=><p key={h.hours}>+{h.hours} h · {h.lat}°, {h.lon}° · historical mean error {h.uncertainty_radius_km} km</p>)}
  </div>:<p>{data.experimental_track?.reason}</p>}
  <p className="text-sm">Advisory wind band only · averaging period unavailable. GDACS positions lack the wind history required for internal intensity and genesis forecasts. Forecast path comes from GDACS.</p>
  <div className="grid gap-3 md:grid-cols-2"><CyclonePanel detail={data} loading={false} error={null} onClose={()=>pick('')} onRetry={()=>update(retry+1)}/><WeatherPanel weather={wx} loading={!wx&&!wxError} error={wxError||null} onRetry={()=>update(retry+1)}/></div></>}
 </div>
}
