/** Mode HP selalu potret: kunci layar bila browser mengizinkan (aplikasi terpasang / layar penuh),
 *  dan bila tidak, tampilkan pesan agar HP diputar tegak (tidak ada tata letak landscape di HP). */
const isPhone=()=>window.matchMedia('(pointer:coarse)').matches&&Math.min(screen.width,screen.height)<600

async function lock(){
  if(!isPhone())return
  try{await (screen.orientation as ScreenOrientation&{lock?:(o:string)=>Promise<void>}).lock?.('portrait')}catch{/* hanya didukung di PWA terpasang / layar penuh */}
}

export function initOrientation(){
  const d=document.createElement('div')
  d.id='rot-lock';d.setAttribute('role','alert')
  d.innerHTML='<svg viewBox="0 0 48 48" width="54" height="54" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="15" y="6" width="18" height="36" rx="4"/><path d="M22 37h4"/><path d="M40 20a16 16 0 0 0-6-9M40 12v8h-8" opacity=".7"/></svg><b>Putar HP ke posisi tegak</b><span>HRB FAST dirancang untuk mode potret.</span>'
  document.body.appendChild(d)
  void lock()
  window.addEventListener('orientationchange',()=>void lock())
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void lock()})
}
