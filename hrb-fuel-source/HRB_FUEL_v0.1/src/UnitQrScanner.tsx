import { useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle, Camera } from 'lucide-react'

/** Camera-only scanner; keyboard/manual IDs cannot bypass the scan UI. */
export function UnitQrScanner({onDecoded}:{onDecoded:(payload:string)=>void}){
 const id='hrb-qr-unit-'+useId().replace(/[^a-zA-Z0-9_-]/g,'')
 const once=useRef(false)
 const [error,setError]=useState('')
 const callback=useRef(onDecoded)
 callback.current=onDecoded
 useEffect(()=>{
  let mounted=true
  let qr:{clear:()=>Promise<void>}|null=null
  void import('html5-qrcode').then(({Html5QrcodeScanner,Html5QrcodeScanType})=>{
   if(!mounted)return
   const scanner=new Html5QrcodeScanner(id,{
    fps:10,
    qrbox:{width:220,height:220},
    supportedScanTypes:[Html5QrcodeScanType.SCAN_TYPE_CAMERA],
    rememberLastUsedCamera:true
   },false)
   qr=scanner
   scanner.render(
    decodedText=>{
     if(once.current)return
     once.current=true
     callback.current(decodedText)
    },
    ()=>{/* per-frame decoding failures are normal while searching QR */}
   )
  }).catch(e=>{if(mounted)setError(e instanceof Error?e.message:String(e))})
  return ()=>{
   mounted=false
   if(qr)void qr.clear().catch(()=>{})
  }
 },[id])
 return <div>
  <div className="info-note" style={{marginBottom:14}}>
   <Camera size={18}/><p>Arahkan kamera HP ke QR Code yang terpasang pada kendaraan/mesin. Jangan memindai QR voucher atau QR unit lain. Izinkan akses kamera jika diminta.</p>
  </div>
  {error&&<div className="error" role="alert"><AlertTriangle size={17}/>{error}</div>}
  <div id={id} style={{maxWidth:540,margin:'0 auto',width:'100%'}}/>
  <p className="approval-caption">Jika kamera gagal terbuka, pastikan HTTPS dan izin kamera aktif. Gunakan browser HP yang mendukung kamera. Pengisian tidak dapat dilanjutkan tanpa verifikasi QR.</p>
 </div>
}
