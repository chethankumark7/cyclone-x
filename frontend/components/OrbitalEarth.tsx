'use client'
import {useEffect,useRef,useState} from 'react'
import {Play,Pause} from 'lucide-react'

export default function OrbitalEarth(){
 const mount=useRef<HTMLDivElement>(null)
 const [playing,setPlaying]=useState(true)
 const [failed,setFailed]=useState(false)
 const running=useRef(true)
 running.current=playing
 useEffect(()=>{
  const el=mount.current!
  let dead=false,cleanup=()=>{}
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)setPlaying(false)
  async function setup(){
   const T=await import('three')
   if(dead)return
   const loader=new T.TextureLoader()
   const maps=await Promise.all(['earth-blue-marble.jpg','earth-night.jpg','cloud-mask.png'].map(name=>loader.loadAsync('/textures/'+name)))
   if(dead){maps.forEach(t=>t.dispose());return}
   maps.forEach(t=>{t.wrapS=T.RepeatWrapping;t.anisotropy=2})
   const renderer=new T.WebGLRenderer({alpha:true,antialias:true})
   const scene=new T.Scene()
   const camera=new T.PerspectiveCamera(34,1,.1,30)
   camera.position.z=3.6
   const sphere=new T.SphereGeometry(1,128,96)
   const surface=new T.ShaderMaterial({
    uniforms:{dayMap:{value:maps[0]},nightMap:{value:maps[1]},vapour:{value:maps[2]},drift:{value:0}},
    vertexShader:'varying vec2 coord; varying vec3 N,V; void main(){coord=uv;N=normalMatrix*normal;vec4 p=modelViewMatrix*vec4(position,1.);V=-p.xyz;gl_Position=projectionMatrix*p;}',
    fragmentShader:[
     'uniform sampler2D dayMap,nightMap,vapour; uniform float drift; varying vec2 coord;varying vec3 N,V;void main(){',
     'vec3 n=normalize(N),v=normalize(V),sun=normalize(vec3(-.86,.63,.18));',
     'float light=dot(n,sun),edge=1.-max(dot(n,v),0.);',
     'float cloud=texture2D(vapour,coord+vec2(drift,0.)).a;',
     'vec3 day=texture2D(dayMap,coord).rgb; vec3 night=texture2D(nightMap,coord).rgb;',
     'float ocean=smoothstep(.02,.19,day.b-day.r);',
     'day=mix(day,day*vec3(.34,.79,1.16),ocean);',
     'day=mix(day,vec3(.96,.99,1.),min(1.,cloud*1.7));',
     'day+=ocean*pow(max(dot(reflect(-sun,n),v),0.),28.)*vec3(.38,.57,.65);',
     'vec3 col=mix(night*vec3(.98,.75,.57)+vec3(.005,.018,.04),day*(.46+.74*max(light,0.)),smoothstep(-.24,.27,light));',
     'col+=vec3(.17,.52,1.)*(pow(edge,2.4)*.92+pow(edge,12.)*.82)*smoothstep(-.65,.22,light);',
     'gl_FragColor=vec4(col,1.);}'
    ].join('\n')
   })
   const globe=new T.Mesh(sphere,surface)
   globe.rotation.order='ZXY';globe.rotation.set(.25,-2.76,-.24)
   scene.add(globe)
   el.appendChild(renderer.domElement)
   const resize=new ResizeObserver(()=>{const w=el.clientWidth;renderer.setSize(w,w);renderer.render(scene,camera)})
   resize.observe(el)
   let last=0,frame=0,drag:number|null=null,offset=0
   const down=(e:PointerEvent)=>{drag=e.clientX;el.setPointerCapture(e.pointerId)}
   const move=(e:PointerEvent)=>{if(drag!==null){offset+=(e.clientX-drag)*.006;drag=e.clientX}}
   const up=()=>{drag=null}
   el.onpointerdown=down;el.onpointermove=move;el.onlostpointercapture=up
   function animate(t:number){
    frame=requestAnimationFrame(animate)
    if(t-last<31)return
    const dt=Math.min(.065,(t-last)/1000);last=t
    if(document.hidden)return
    if(running.current&&drag===null){globe.rotation.y+=dt*.066;surface.uniforms.drift.value-=dt*.0016}
    globe.rotation.y+=offset;offset=0
    renderer.render(scene,camera)
   }
   frame=requestAnimationFrame(animate)
   cleanup=()=>{cancelAnimationFrame(frame);resize.disconnect();el.onpointerdown=el.onpointermove=el.onlostpointercapture=null;maps.forEach(t=>t.dispose());sphere.dispose();surface.dispose();renderer.dispose();renderer.domElement.remove()}
  }
  setup().catch(()=>{if(!dead)setFailed(true)})
  return ()=>{dead=true;cleanup()}
 },[])
 return <><div className="earth-stage" ref={mount} aria-label="Rotating Earth. Drag to turn.">{failed&&<div className="orb" style={{width:'95%',height:'95%',animationPlayState:playing?'running':'paused'}}/>}</div>
 <button className="spin-switch" onClick={()=>setPlaying(!playing)} aria-label={playing?'Pause Earth rotation':'Play Earth rotation'}>{playing?<Pause size={14}/>:<Play size={14}/>}{playing?'Pause rotation':'Play rotation'}</button></>
}
