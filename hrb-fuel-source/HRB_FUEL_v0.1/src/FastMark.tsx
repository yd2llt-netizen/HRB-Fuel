import { useId } from 'react'

/** Logo HRB FAST: bentuk tetap, warna mengikuti tema aktif (biru/hijau, terang/gelap) lewat variabel CSS --f-*. */
export function FastMark({className}:{className?:string}){
 const id=useId().replace(/[^a-zA-Z0-9]/g,'')
 return <svg className={'fast-mark'+(className?' '+className:'')} viewBox="0 0 512 512" aria-hidden="true" focusable="false">
  <defs>
   <linearGradient id={id+'b'} x1="60" y1="40" x2="460" y2="480" gradientUnits="userSpaceOnUse"><stop offset="0" style={{stopColor:'var(--f-or2)'}}/><stop offset="1" style={{stopColor:'var(--f-or)'}}/></linearGradient>
   <linearGradient id={id+'d'} x1="256" y1="90" x2="256" y2="410" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#fff"/><stop offset="1" style={{stopColor:'color-mix(in srgb,var(--f-or) 14%,#fff)'}}/></linearGradient>
  </defs>
  <rect width="512" height="512" rx="118" fill={`url(#${id}b)`}/>
  <circle cx="400" cy="112" r="150" fill="#fff" opacity=".08"/>
  <path d="M256 84C256 84 142 212 142 306a114 114 0 0 0 228 0C370 212 256 84 256 84Z" fill={`url(#${id}d)`}/>
  <path d="M282 188 208 316h44l-18 92 84-132h-47l19-88Z" style={{fill:'var(--f-or)'}}/>
  <path d="M104 410h58M84 440h92" stroke="#fff" strokeWidth="16" strokeLinecap="round" opacity=".55"/>
 </svg>
}
