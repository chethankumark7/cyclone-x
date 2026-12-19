'use client'
import Link from 'next/link'
import {usePathname} from 'next/navigation'
export default function SiteNav(){
 const path=usePathname().replace(/\/$/,'')||'/'
 return <header className="cx-nav"><Link className="cx-word" href="/" aria-label="CYCLONE-X home"><img src="/cyclone.svg" width="32" height="32" alt=""/>CYCLONE-X</Link>
 <nav>{[['/','Overview'],['/explore','Explore Earth'],['/lab','Cyclone Lab']].map(([href,title])=><Link key={href} href={href} aria-current={path===href?'page':undefined}>{title}</Link>)}</nav>
 <a className="edition" href="/credits.html" title="Sources and licenses">Research edition</a></header>
}
