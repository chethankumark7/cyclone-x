'use client'
import {useEffect,useMemo,useState} from 'react'
import GlobeView,{type GlobeFocus,type GlobeMarker,type GlobeCone,type GlobePath,type GlobeOverlayPoint} from '../GlobeView'
import {sample,type Fix} from '@/lib/flow'
import {apiGet,errorMessage} from '@/lib/api'
import type {GridResponse,HistoricalDetail,ActiveCycloneDetail} from '@/lib/types'

type Layers={markers:GlobeMarker[],paths:GlobePath[],cones:GlobeCone[],overlayPoints:GlobeOverlayPoint[]}
type Props={detail?:HistoricalDetail,active?:ActiveCycloneDetail,countries:any[],focus:GlobeFocus|null,layers:Layers}
export default function StormPlayback({detail,active,countries,focus,layers}:Props){
 const [mode,modeSet]=useState('Reconstruction')
 const [running,run]=useState(false),[speed,rate]=useState(1)
 const [tracks,showTracks]=useState(true),[errors,showErrors]=useState(false),[clouds,showClouds]=useState(true)
 const [texture,image]=useState(''),[notice,status]=useState('')
 const p=detail?.analysis.analysis_point??{...active!.current,time:active!.current.valid_at??active!.provenance.updated_at}
 const [field,grid]=useState<(GridResponse&{values:Record<string,number|null>,units:Record<string,string>,vorticity:number|null})|null>(null)
 const [attempt,retry]=useState(0)
 const [cinema,expand]=useState(false)
 useEffect(()=>{
   if(!cinema)return
   const prev=document.body.style.overflow
   document.body.style.overflow='hidden'
   const exit=(e:KeyboardEvent)=>{if(e.key==='Escape')expand(false)}
   window.addEventListener('keydown',exit)
   return ()=>{document.body.style.overflow=prev;window.removeEventListener('keydown',exit)}
 },[cinema])
 const [failure,fail]=useState(''),[flow,wind]=useState(false)
 useEffect(()=>{
   if(!p.time||!detail)return
   fail('');const c=new AbortController()
   apiGet<NonNullable<typeof field>>('/environment?lat='+p.lat+'&lon='+p.lon+'&at='+encodeURIComponent(p.time),c.signal)
     .then(grid).catch(e=>{if(!c.signal.aborted)fail(errorMessage(e))})
   return ()=>c.abort()
 },[p.time,p.lat,p.lon,detail,attempt])
 const history:Fix[]=detail?.track??active!.observed_track.filter(f=>f.time)
 const pred=detail?.analysis.predictions
 const future:Fix[]=active?active.forecast_track.filter(f=>f.time&&Date.parse(f.time)>Date.parse(p.time!)):
  (pred?.track.horizons??[]).map(h=>({lat:h.lat,lon:h.lon,time:h.valid_at,wind_kt:pred?.intensity.horizons?.find(v=>v.hours===h.hours)?.wind_kt}))
 const satellite=mode==='Satellite observation',forecast=mode==='Forecast'
 const series=forecast?[p,...future]:history.length>1?history:[p]
 const first=Date.parse(series[0].time!),last=Date.parse(series.at(-1)!.time!)
 const initial=Date.parse(p.time!)
 const [cursor,seek]=useState(Number.isFinite(initial)?initial:first)
 const clock=Math.min(last,Math.max(first,cursor))
 const day=Number.isFinite(clock)?new Date(clock).toISOString().slice(0,10):''
 const current:Fix=mode==='Reconstruction'||!Number.isFinite(clock)?p:sample(series,clock)
 const exact=series.some(r=>r.time&&Date.parse(r.time)===clock)
 useEffect(()=>{
  if(!running||(satellite&&!texture))return
  const id=setInterval(()=>seek(t=>Math.min(last,t+speed*(satellite?86400000:360000))),satellite?3000:60)
  return ()=>clearInterval(id)
 },[running,last,speed,satellite,texture])
 useEffect(()=>{if(clock>=last)run(false)},[clock,last])
 useEffect(()=>{
  image('');status('')
  if(!satellite||!day)return
  const ctrl=new AbortController()
  let url=''
  status('Loading MODIS Aqua · '+day)
  fetch('/api/py/satellite/global?kind=truecolor&date='+day,{signal:ctrl.signal}).then(async r=>{
   if(!r.ok||r.headers.get('X-CycloneX-Date')!==day)throw Error()
   const b=await r.blob()
   if(ctrl.signal.aborted)return
   url=URL.createObjectURL(b);image(url);status('MODIS Aqua · '+day+' UTC · daily composite · overpass times vary')
  }).catch(()=>{if(!ctrl.signal.aborted){run(false);status('No verified composite for '+day+' · base map only')}})
  return ()=>{ctrl.abort();if(url)URL.revokeObjectURL(url)}
 },[day,satellite])
 const name=detail?.meta.name??active!.name
 const label=forecast?(active?'GDACS advisory playback':'Experimental forecast visualization'):satellite?'Satellite observation':'Data-driven atmospheric reconstruction'
 const markers:GlobeMarker[]=[{id:'cursor',selected:false,lat:current.lat,lng:current.lon,name:'',color:'#fbbf24',radius:current.eye_km ? .001 : .065,wind:current.wind_kt,
  eye:current.eye_km,radii:current.r34_km,sublabel:label}]
 const selected=detail?.analysis.analysis_point
 const paths=useMemo(()=>tracks?layers.paths:[],[tracks,layers.paths])
 const cones=useMemo(()=>errors?layers.cones:[],[errors,layers.cones])
 const [target,move]=useState(focus)
 const [follow,lock]=useState(false)
 useEffect(()=>{
  if(!follow||!target)return
  if(Math.abs(current.lat-target.lat)>3||Math.abs(current.lon-target.lng)>4)
    move({lat:current.lat,lng:current.lon,altitude:.32,token:Date.now()})
 },[current.lat,current.lon,follow,target])
 const range=Number.isFinite(last-first)&&last>first
 const view=useMemo(()=>target?{...target,altitude:.32}:null,[target])
 const report=()=>{const a=document.createElement('a')
 a.download='CYCLONE-X-'+(detail?.meta.sid??active?.id)+'.json'
 a.href=URL.createObjectURL(new Blob([JSON.stringify({generated:new Date(),label,analysis:detail??active,environment:field,position:current,interpolated:mode!=="Reconstruction"&&!exact,satellite:notice,limitations:'Experimental research only. No calibrated prediction interval. Cloud geometry is illustrative.'},null,2)],{type:'application/json'}))
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)}
 return <section className={cinema?"player cinema":"player"}>
  <div className="player-modes">
   {['Reconstruction','Satellite observation',detail?'Historical replay':'Advisory history','Forecast'].map(m=><button key={m} aria-pressed={mode===m} className={'btn text-xs '+(mode===m?'!border-sky-400 !text-sky-200':'')} disabled={m==='Forecast'&&(!future.length||!Number.isFinite(initial))} onClick={()=>{modeSet(m);showErrors(m==="Forecast");run(false);seek(m==='Forecast'?initial:m.endsWith('replay')||m.endsWith('history')?first:initial)}}>{m}</button>)}
   <button className="btn ml-auto" onClick={()=>expand(!cinema)}>{cinema?'Exit focus':'Focus view'}</button>
   <button className="btn text-xs" onClick={report}>Export report ↓</button>
  </div>
  <div className="storm-stage">
   <GlobeView countries={countries} markers={markers} paths={paths} cones={cones} overlayPoints={tracks?layers.overlayPoints:[]} focus={view} textureUrl={satellite?texture:null} clouds={!satellite&&clouds} field={flow&&mode==="Reconstruction"?field:null} cover={mode==="Reconstruction"?field?.values.cloud_cover:null}/>
   <div className="storm-caption">
    <p className="eyebrow text-sky-300">{active?'GDACS advisory':'Historical · IBTrACS'} · {detail?.meta.sid??active?.id}</p>
    <h2>{name}</h2>
    <p className="storm-speed">{current.wind_kt==null?'Wind unavailable':current.wind_kt.toFixed(1)+' kt'}</p>
    <p>{label}</p>
    <p className="mono mt-1 text-slate-300">{current.lat.toFixed(2)}°, {current.lon.toFixed(2)}° · {current.time?.slice(0,16).replace('T',' ')} UTC</p>
    <p className="text-amber-200">{!exact&&mode!=='Reconstruction'?'Interpolated position · ':''}{notice}</p>
   </div>
  </div>
  <div className="time-console">
   <div className="flex flex-wrap items-center gap-2">
    <button className="btn" disabled={!range} onClick={()=>{if(mode==='Reconstruction')modeSet(detail?'Historical replay':'Advisory history');if(clock>=last)seek(first);run(!running)}}>{running?'Pause':'Play'}</button>
    <button className="btn" disabled={!range} onClick={()=>{run(false);seek(first);if(mode==='Reconstruction')modeSet(detail?'Historical replay':'Advisory history')}}>Restart</button>
    <input className="min-w-24 flex-1 accent-sky-400" type="range" aria-label="Storm playback time" min={range?first:0} max={range?last:1} step="60000" value={range?clock:0} disabled={!range} onChange={e=>{run(false);seek(+e.target.value);if(mode==='Reconstruction')modeSet(detail?'Historical replay':'Advisory history')}}/>
    <select aria-label="Playback speed" className="rounded bg-slate-800 p-2" value={speed} onChange={e=>rate(+e.target.value)}>{[.5,1,2,4].map(s=><option key={s} value={s}>{s}×</option>)}</select>
    <button className="btn" onClick={()=>move({lat:current.lat,lng:current.lon,altitude:.32,token:Date.now()})}>Centre</button>
   </div>
   <div className="flex flex-wrap gap-4">
    {satellite&&<span className="text-sky-200">Playback advances by daily composite. Black gaps indicate missing swaths.</span>}
    <label><input type="checkbox" checked={clouds&&!satellite} disabled={satellite} onChange={()=>showClouds(!clouds)}/> Clouds</label>
    {detail&&<label><input type="checkbox" disabled={!field||mode!=="Reconstruction"} checked={mode==="Reconstruction"&&flow} onChange={()=>wind(!flow)}/> Interpolated wind · reconstruction only</label>}
    <label><input type="checkbox" checked={follow} onChange={()=>lock(!follow)}/> Follow storm</label>
    <label><input type="checkbox" checked={tracks} onChange={()=>showTracks(!tracks)}/> Tracks · blue history / amber forecast</label>
    <label><input type="checkbox" checked={errors} onChange={()=>showErrors(!errors)}/> {active?'Advisory cones':'Historical mean error circles'}</label>
   </div>
   {failure&&<button className="btn" onClick={()=>retry(attempt+1)}>Retry historical weather</button>}
   {detail&&<details className="rounded-lg border border-white/10 p-3">
    <summary className="cursor-pointer text-sky-200">{field?field.source+' · '+field.valid_at+(field.stale?' · stale cache':''):failure||'Loading historical environment…'}</summary>
    {field&&<><p className="my-2">At initialization only · sampled 5 × 5 grid · longer streaks indicate faster wind. Environment is excluded from model inputs.</p>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3">{Object.entries(field.values).filter(([k])=>k!=='time').map(([k,v])=><div key={k} className="rounded bg-slate-800/60 p-2">{k.replaceAll('_',' ')}<br/><strong>{v??'Unavailable'} {field.units[k]}</strong></div>)}<div>Derived 10 m relative vorticity<br/>{field.vorticity?.toExponential(2)??'Unavailable'} s⁻¹</div></div></>}
   </details>}
   <details className="data-notes"><summary>Forecast timing, wind scale and sources</summary><p>Initialized {p.time??'time unavailable'} · {future.length?future.map(f=>f.time?.slice(0,16)).join(' / ')+' UTC':'No usable forecast positions'} · Calibrated uncertainty unavailable.</p>
   {!satellite&&<p>Estimated cloud shape and circulation · {current.r34_km?.some(r=>r)?'scaled by USA 34 kt quadrants':'illustrative size from wind'} · {current.eye_km?'USA eye diameter '+current.eye_km.toFixed(1)+' km (unreviewed)':'no eye measurement'}</p>}
   {detail&&<><p>NOAA IBTrACS v04r01 · downloaded {detail.provenance.archive_downloaded} · {detail.provenance.stale?'STALE':'within cache lifetime'} · {detail.meta.season==null?"Unknown season":detail.meta.season>=2025?'Held-out season':'Training period · internal replay'}</p>
   <p>Analysis wind · {selected?.wind_source??'Unavailable'} {selected?.agency} · {selected?.period} · {selected?.standard} · {selected?.category_label}. No averaging conversion.</p></>}
   </details>
  </div>
 </section>
}
