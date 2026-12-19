import * as T from 'three'

// A local spherical patch. Tangent axes are recalculated at each storm centre.
export function stormShell(){
 const uniforms={
   seconds:{value:0},hand:{value:1},strength:{value:0},clear:{value:0},opacity:{value:1},
   extent:{value:0},axis:{value:new T.Vector3()},east:{value:new T.Vector3()},north:{value:new T.Vector3()},
   quadrants:{value:new T.Vector4()},resolution:{value:5}
 }
 const material=new T.ShaderMaterial({
  transparent:true,depthWrite:false,side:T.DoubleSide,uniforms,
  vertexShader:`
   varying vec2 local;
   uniform vec3 axis,east,north;
   uniform float extent;
   void main(){
     local=position.xy;
     vec3 p=normalize(axis+extent*(east*local.x+north*local.y));
     gl_Position=projectionMatrix*modelViewMatrix*vec4(p*101.04,1.);
   }`,
  fragmentShader:`
   varying vec2 local;
   uniform float seconds,hand,strength,clear,opacity;
   uniform vec4 quadrants;
   uniform int resolution;
   float hash(vec2 p){
     vec3 c=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
     c+=dot(c,c.yzx+33.33);
     return fract((c.x+c.y)*c.z);
   }
   float noise2(vec2 p){
     vec2 g=floor(p),f=fract(p);
     f=f*f*(3.-2.*f);
     return mix(mix(hash(g),hash(g+vec2(1,0)),f.x),mix(hash(g+vec2(0,1)),hash(g+1.),f.x),f.y);
   }
   float turbulence(vec2 p){
     float f=0.,weight=.52;
     for(int i=0;i<6;i++){
       if(i>=resolution)break;
       f+=weight*noise2(p);
       p=mat2(1.65,1.26,-1.26,1.65)*p+7.4;
       weight*=.54;
     }
     return f;
   }
   mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
   void main(){
     float distanceKm=length(local);
     if(distanceKm>=1.)discard;
     vec2 q=smoothstep(vec2(-.23),vec2(.23),local);
     float reach=mix(mix(quadrants.z,quadrants.y,q.x),mix(quadrants.w,quadrants.x,q.x),q.y);
     float r=distanceKm/max(.2,reach);
     float time=seconds*(.085+.215*strength);
     vec2 warped=rot(hand*(3.6*log(1.+3.*r)-time))*local;
     float cloud=turbulence(warped*5.5+vec2(.0,time*.15));
     float grain=turbulence(warped*23.+cloud*1.7-time*.14);
     float a=atan(warped.y,warped.x);
     float bands=sin(3.*a+cloud*5.+r*3.)*.1+cos(5.*a+grain*2.)*.06;
     float layers=(1.-r)*.72+cloud*.97+grain*.47+bands;
     float mass=smoothstep(.85,1.39,layers)*(1.-smoothstep(.64,1.,r));
     float wall=clear>0.?smoothstep(clear*.78,clear*1.24,distanceKm):1.;
     float crown=1.-smoothstep(.04,.37,r);
     mass=max(mass,crown*(.65+.35*strength));
     vec3 color=mix(vec3(.34,.52,.68),vec3(.96,.99,1.),smoothstep(.62,1.5,layers));
     color*=.75+.38*grain+.12*crown;
     gl_FragColor=vec4(color,mass*wall*opacity);
   }`
 })
 const mesh=new T.Mesh(new T.PlaneGeometry(2,2,20,20),material)
 mesh.frustumCulled=false;mesh.raycast=()=>{};mesh.visible=false
 return {mesh,uniforms}
}
