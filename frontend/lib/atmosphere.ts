import * as T from 'three'
import {stormShell} from './stormShell'
import {vector} from './flow'
import type {GridResponse} from './types'
import type {GlobeMarker} from '../components/GlobeView'

export type Layers={storms:GlobeMarker[],field?:GridResponse|null,clouds:boolean,cover?:number|null}
const rad=Math.PI/180
const noise=(i:number)=>Math.abs(Math.sin(i*152.312+5)*14517)%1
// Coordinates use the globe's own latitude/longitude transform, including altitude.
export function atmosphere(g:any,live:{current:Layers},quality:string,density:number,res:number,report:(fps:number)=>void){
 const scene=g.scene(),renderer=g.renderer()
 const group=new T.Group()
 scene.add(group)
 const shells=Array.from({length:6},()=>stormShell())
 for(const s of shells)group.add(s.mesh)
 let level=quality==='Auto'?(navigator.hardwareConcurrency<=8?1:2):['Low','Medium','High'].indexOf(quality)
 const tune=()=>renderer.setPixelRatio(Math.min(window.devicePixelRatio,[.8,1,1.5][level]))
 tune()
 const max=6*res
 function geometry(count:number){
   const geom=new T.BufferGeometry()
   geom.setAttribute('position',new T.BufferAttribute(new Float32Array(count*3),3))
   geom.setAttribute('style',new T.BufferAttribute(new Float32Array(count*3),3))
   return geom
 }
 const fog=geometry(max),wind=geometry(density*2)
 const material=new T.ShaderMaterial({
  transparent:true,depthWrite:false,
  uniforms:{scale:{value:1}},
  vertexShader:`attribute vec3 style;
  varying vec2 shade;
  uniform float scale;
  void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*p;
    gl_PointSize=clamp(style.x*scale/(-p.z),1.5,70.);
    shade=style.yz;
  }`,
  fragmentShader:`varying vec2 shade;
  void main(){
   vec2 q=gl_PointCoord*2.-1.;
   float d=dot(q,q);
   float a=(1.-smoothstep(.0,1.,d))*(.82+.18*sin(10.*q.x+3.*sin(q.y*5.))*cos(13.*q.y));
   gl_FragColor=vec4(mix(vec3(.41,.70,.88),vec3(1.,.99,.96),shade.x),a*shade.y);
  }`
 })
 const system=new T.Points(fog,material)
 const tints=new Float32Array(density*6)
 for(let j=0;j<density;j++)tints.set([.09,.42,.65,.91,1,1],j*6)
 wind.setAttribute('color',new T.BufferAttribute(tints,3))
 const streaks=new T.LineSegments(wind,new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.86,depthWrite:false}))
 for(const o of [system,streaks]){o.frustumCulled=false;o.raycast=()=>{};group.add(o)}
 const seeds=Array.from({length:density},(_,i)=>[noise(i),noise(i+3001),noise(i+53)])
 let raf=0,prev=performance.now(),start=prev,frames=0,phase=0
 function tick(now:number){
  raf=requestAnimationFrame(tick)
  const dt=Math.min(.08,(now-prev)/1000);prev=now;phase+=dt
  frames++
  if(now-start>2200){
   const fps=Math.round(1000*frames/(now-start))
   if(!document.hidden){
    report(fps)
    if(quality==='Auto'&&fps<23&&level>0){level--;tune()}
   }
   start=now;frames=0
  }
  const {storms,clouds,field,cover}=live.current
  material.uniforms.scale.value=renderer.domElement.height*.92
  let n=0,m=0
  const fraction=[.33,.65,1][level]
  let shellIndex=0
  for(const s of shells)s.mesh.visible=false
  if(clouds)for(const p of storms.slice(0,6)){
   if(p.wind==null||p.wind<=0)continue
   const spin=p.lat<0?-1:1,strength=Math.min(1,p.wind/115)
   const radii=p.radii?.filter((r):r is number=>r!=null&&r>0)??[]
   const size=radii.length?radii.reduce((a,b)=>a+b)/radii.length*1.7:145+strength*315
   const eye=(p.eye??0)/2
   const shell=shells[shellIndex++],u=shell.uniforms
   shell.mesh.visible=true
   const q=Array.from({length:4},(_,i)=>p.radii?.[i]?p.radii[i]!*1.7:size)
   const outer=Math.max(...q,size)
   u.extent.value=outer/6371
   u.quadrants.value.set(...q.map(x=>x/outer))
   u.seconds.value=phase;u.hand.value=spin;u.strength.value=strength
   u.clear.value=eye/outer;u.resolution.value=level+4
   u.opacity.value=cover!=null&&storms.length===1 ? .42+.58*cover/100 : .94
   const center=g.getCoords(p.lat,p.lng,0)
   u.axis.value.set(center.x,center.y,center.z).normalize()
   u.east.value.set(Math.cos(p.lng*rad),0,-Math.sin(p.lng*rad))
   u.north.value.crossVectors(u.axis.value,u.east.value).normalize()
   const count=Math.floor(res*fraction)
   for(let j=0;j<count;j++){
    const i=j+37,particle=j%12===0
    const radius=noise(i)**1.23
    const turn=phase*(.24+strength*.68)
    const angle=spin*(turn*(particle?1.6-radius:.33)-3.6*Math.log(1+3*radius)+Math.sin(radius*9+turn)*.14)+[0,1.78,3.56,5.17][j%4]+(noise(i+21)-.5)*(.66+radius*.54)
    const sector=(Math.floor(4.5-angle/1.5707963)%4+4)%4
    const reach=p.radii?.[sector]
    const r=eye+radius*((reach?reach*1.7:size)-eye)*(.94+.12*noise(i+70))
    const lat=p.lat+Math.sin(angle)*r/111.195
    const lng=p.lng+Math.cos(angle)*r/(111.195*Math.max(.1,Math.cos(p.lat*rad)))
    const z=noise(i+66)
    const v=g.getCoords(lat,lng,.008+.009*(1-radius)*z)
    fog.attributes.position.setXYZ(n,v.x,v.y,v.z)
    const moisture=cover!=null&&storms.length===1 ? .35+.65*cover/100 : 1
    const opacity=(.24+.37*strength)*(.55+.45*(1-radius))*moisture*Math.sqrt(1600/count)
    const diameter=particle?9:Math.min(eye?Math.max(5,2*r-2*eye+6):180,(26+noise(i+90)*63)*(1.24-.74*radius))
    fog.attributes.style.setXYZ(n++,diameter/63.71,particle?0:.44+.55*z,particle ? .85 : opacity*.35)
   }
  }
  if(field){
   const {lat_max,lat_min,lon_max,lon_min}=field.bbox
   const h=lat_max-lat_min,w=lon_max-lon_min
   for(let j=0;j<density*fraction;j++){
    const seed=seeds[j]
    if(seed[2]>1||seed[0]>=1||seed[1]>=1||seed[0]<0||seed[1]<0){
     seed[0]=noise(j+now);seed[1]=noise(j-now);seed[2]=0
    }
    const [x,y]=seed,lat=lat_max-h*y,lng=lon_min+w*x
    const flow=vector(field.points,field.grid.cols,x*(field.grid.cols-1),y*(field.grid.rows-1))
    if(!flow){seed[2]=2;continue}
    const u=flow[0]/(111.195*Math.cos(lat*rad)),v=flow[1]/111.195
    const speed=Math.min(h,w)*.48
    const a=g.getCoords(lat,lng,.012),b=g.getCoords(lat+v*speed*.27,lng+u*speed*.27,.012)
    wind.attributes.position.setXYZ(m++,a.x,a.y,a.z)
    wind.attributes.position.setXYZ(m++,b.x,b.y,b.z)
    seed[0]+=u*dt*speed/w;seed[1]-=v*dt*speed/h;seed[2]+=dt*.32
   }
  }
  fog.setDrawRange(0,n);wind.setDrawRange(0,m)
  if(n){fog.attributes.position.needsUpdate=true;fog.attributes.style.needsUpdate=true}
  if(m)wind.attributes.position.needsUpdate=true
 }
 raf=requestAnimationFrame(tick)
 return ()=>{cancelAnimationFrame(raf);scene.remove(group);for(const s of shells){s.mesh.geometry.dispose();s.mesh.material.dispose()}fog.dispose();wind.dispose();material.dispose();streaks.material.dispose()}
}
