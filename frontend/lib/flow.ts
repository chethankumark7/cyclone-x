export type Fix={lat:number,lon:number,time:string|null,wind_kt?:number|null,eye_km?:number|null,r34_km?:(number|null)[]}
export const wrap=(x:number)=>((x+540)%360)-180
export function sample(track:Fix[],t:number){
 const i=track.findIndex(p=>Date.parse(p.time!)>=t)
 if(i<=0)return track[i<0?track.length-1:0]
 const a=track[i-1],b=track[i],f=(t-Date.parse(a.time!))/(Date.parse(b.time!)-Date.parse(a.time!))
 if(f>=1)return b
 const mix=(x?:number|null,y?:number|null)=>x==null||y==null?null:x+(y-x)*f
 return {lat:mix(a.lat,b.lat)!,lon:wrap(a.lon+wrap(b.lon-a.lon)*f),time:new Date(t).toISOString(),
 wind_kt:mix(a.wind_kt,b.wind_kt),eye_km:mix(a.eye_km,b.eye_km),r34_km:a.r34_km?.map((x,j)=>mix(x,b.r34_km?.[j]))}
}
export function vector(points:{wind_direction_deg:number|null,wind_kmh:number|null}[],cols:number,x:number,y:number){
 const i=Math.floor(y)*cols+Math.floor(x),dx=x%1,dy=y%1
 let u=0,v=0
 for(let k=0;k<4;k++){
  const p=points[i+(k%2)+(k>>1)*cols]
  if(p?.wind_direction_deg==null||p.wind_kmh==null)return null
  const a=p.wind_direction_deg*Math.PI/180
  const s=-p.wind_kmh*(k%2?dx:1-dx)*(k>1?dy:1-dy)
  u+=s*Math.sin(a);v+=s*Math.cos(a)
 }
 return [u,v]
}
