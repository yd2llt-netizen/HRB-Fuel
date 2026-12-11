import { Component, useEffect, useState, type ReactNode } from 'react'

/** Sementara menunggu sesi / data akun: tidak pernah layar kosong. Bila terlalu lama, tawarkan muat ulang. */
export function Booting(){
 const [slow,setSlow]=useState(false)
 useEffect(()=>{const t=window.setTimeout(()=>setSlow(true),10000);return()=>window.clearTimeout(t)},[])
 return <div className="boot" role="status" aria-live="polite">
  <span className="boot-spin" aria-hidden="true"/>
  {slow&&<div className="boot-slow"><b>Memuat lebih lama dari biasanya</b><p>Sinyal mungkin lemah. Tunggu sebentar atau muat ulang.</p>
   <button type="button" onClick={()=>window.location.reload()}>Muat ulang</button></div>}
 </div>
}

async function hardReload(){
 try{
  const regs=await navigator.serviceWorker?.getRegistrations?.()
  await Promise.all((regs||[]).map(r=>r.unregister()))
  const keys=await caches?.keys?.()
  await Promise.all((keys||[]).map(k=>caches.delete(k)))
 }catch{/* abaikan */}
 window.location.reload()
}

/** Bila tampilan error, tampilkan pesan + tombol pemulihan, bukan layar putih. */
export class ErrorBoundary extends Component<{children:ReactNode},{err:Error|null}>{
 state={err:null as Error|null}
 static getDerivedStateFromError(err:Error){return {err}}
 componentDidCatch(err:Error){console.error('HRB FAST error:',err)}
 render(){
  const e=this.state.err
  if(!e)return this.props.children
  return <div className="boot err" role="alert">
   <div className="boot-slow">
    <b>Terjadi kesalahan pada tampilan</b>
    <p>Muat ulang dulu. Bila masih sama, tekan "Bersihkan cache" lalu kirim pesan di bawah ini ke pengembang.</p>
    <code>{String(e.message||e).slice(0,300)}</code>
    <div className="boot-btns">
     <button type="button" onClick={()=>window.location.reload()}>Muat ulang</button>
     <button type="button" className="alt" onClick={()=>void hardReload()}>Bersihkan cache</button>
    </div>
   </div>
  </div>
 }
}
