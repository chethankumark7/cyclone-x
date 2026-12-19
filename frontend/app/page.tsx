import Link from 'next/link'
import {ArrowUpRight,ArrowDown,ArrowRight} from 'lucide-react'
import SiteNav from '@/components/SiteNav'
import OrbitalEarth from '@/components/OrbitalEarth'

export default function LandingPage(){
 return <main className="arrival">
 <SiteNav/>
 <section className="orbit-hero">
  <div className="star-field absolute inset-0"/>
  <OrbitalEarth/>
  <div className="intro-copy">
   <div className="kicker"><i/> Tropical cyclone intelligence</div>
   <h1>CYCLONE<span>-X</span></h1>
   <p>Explore Earth’s atmosphere.<br/>Trace a storm from its first winds.</p>
   <div className="routes"><Link href="/explore">Enter Experience <ArrowRight size={20}/></Link><Link href="/lab">Cyclone Lab <ArrowUpRight size={18}/></Link></div>
  </div>
  <a href="#inside" className="discover"><ArrowDown size={17}/> Discover the platform</a>
 </section>
 <section id="inside" className="chapters">
  <div className="kicker">Earth observation  /  Research edition</div>
  <Link href="/explore"><small>01</small><div><h2>Explore Earth</h2><p>Follow the wind across an ocean. Switch from daily satellite imagery to local weather and sea conditions.</p></div><ArrowUpRight/></Link>
  <Link href="/lab"><small>02</small><div><h2>Cyclone Lab</h2><p>Replay a storm, compare forecast paths with the historical record, or analyze an infrared image.</p></div><ArrowUpRight/></Link>
  <footer>Research demonstration only. Use official services for warnings.</footer>
 </section>
 </main>
}
