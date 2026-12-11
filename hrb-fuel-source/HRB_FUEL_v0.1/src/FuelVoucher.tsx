import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Printer, ShieldCheck, X } from 'lucide-react'
import { supabase } from './lib'
import './voucher.css'

type Appr={name?:string|null;at?:string|null;signature?:string|null}
export type VoucherData={
 request_id:string;voucher_no:string;issued_at:string|null;approved_at:string|null;expires_at:string|null
 plate:string|null;register_no:string|null;vehicle:string|null;vehicle_type:string|null
 site_code:string|null;site_name:string|null;station_name:string|null;department:string|null
 meter_type:string|null;meter_start:number|null;item_code:string;item_name:string;liters:number|null;purpose:string|null
 requester_name:string|null;requester_code:string|null
 approvals:Record<string,Appr>
 fulfilled:{attendant?:string|null;actual_liters?:number|null;completed_at?:string|null}|null
}
const SHEETS=[
 {n:1,color:'Putih',to:'Logistik'},
 {n:2,color:'Hijau',to:'Site'},
 {n:3,color:'Merah',to:'GA'}
]
const dateOnly=(s:string|null|undefined)=>{
 if(!s)return ''
 const d=new Date(s)
 return Number.isNaN(d.getTime())?'':d.toLocaleDateString('id-ID',{timeZone:'Asia/Makassar',day:'2-digit',month:'long',year:'numeric'})
}
const dateTime=(s:string|null|undefined)=>{
 if(!s)return '—'
 const d=new Date(s)
 return Number.isNaN(d.getTime())?'—':d.toLocaleString('id-ID',{timeZone:'Asia/Makassar',day:'2-digit',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})+' WITA'
}
const num=(v:number|null|undefined)=>v==null?'':Number(v).toLocaleString('id-ID',{maximumFractionDigits:2})
const sigSrc=(s?:string|null)=>!s?'':s.startsWith('data:')?s:'data:image/png;base64,'+s
const fmtErr=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):String(e)

function Slot({title,sub,name,sig}:{title:string;sub?:string;name?:string|null;sig?:string|null}){
 const src=sigSrc(sig)
 return <div className="vch-slot"><h4>{title}<small>{sub||''}</small></h4>
  <div className="vch-sig">{src&&<img src={src} alt={'Tanda tangan '+title}/>}</div>
  <div className="vch-nm">Nama : <b>{name||''}</b></div></div>
}

export function VoucherSheet({v,sheet}:{v:VoucherData;sheet:number}){
 const ap=v.approvals||{}
 const meter=v.meter_start!=null?`${v.meter_type||''} ${num(v.meter_start)}`.trim():''
 const lines=SHEETS.map(s=><div key={s.n} className={s.n===sheet?'on':''}>Lembar {s.n} {s.color} : {s.to}</div>)
 return <div className="vch-sheet">
  <div className="vch-head">
   <img src="/hrb-logo.png" alt="HRB"/>
   <div className="vch-co"><b>PT. HUTAN RINDANG BANUA</b>
    <span>Jl. Sei Bulu RT. 09/04 Desa Simpang Empat, Sungai Baru - Jorong - Tanah Laut 70882 Indonesia<br/>Phone 051263330 - 0512633331</span></div>
   <div className="vch-lembar">LEMBAR {sheet} — {SHEETS[sheet-1].color.toUpperCase()}<small>untuk {SHEETS[sheet-1].to}</small></div>
  </div>
  <div className="vch-title"><h1>VOUCHER BBM</h1><p>NO VOUCHER : {v.voucher_no}</p></div>
  <div className="vch-info">
   <dl>
    <div><dt>Tanggal</dt><dd>:</dd><dd>{dateOnly(v.issued_at||v.approved_at)}</dd></div>
    <div><dt>No. Polisi</dt><dd>:</dd><dd>{v.plate||''}</dd></div>
    <div><dt>No. Register</dt><dd>:</dd><dd>{v.register_no||''}</dd></div>
    <div><dt>Lokasi</dt><dd>:</dd><dd>{v.site_code||v.site_name||''}</dd></div>
    <div><dt>Tujuan</dt><dd>:</dd><dd>{v.station_name||''}</dd></div>
   </dl>
   <dl>
    <div><dt>Mesin</dt><dd>:</dd><dd></dd></div>
    <div><dt>Departemen</dt><dd>:</dd><dd>{v.department||''}</dd></div>
    <div><dt>Jenis Kendaraan</dt><dd>:</dd><dd>{v.vehicle||v.vehicle_type||''}</dd></div>
    <div><dt>Lainnya.....</dt><dd>:</dd><dd></dd></div>
    <div><dt>KM/HM</dt><dd>:</dd><dd>{meter}</dd></div>
   </dl>
  </div>
  <table className="vch-tbl"><thead><tr><th style={{width:'11%'}}>Kode</th><th>Nama Barang</th><th style={{width:'12%'}}>Jumlah</th><th style={{width:'11%'}}>Satuan</th><th style={{width:'32%'}}>Keterangan</th></tr></thead>
   <tbody>
    <tr><td className="c">{v.item_code}</td><td>{v.item_name}</td><td className="r">{num(v.liters)}</td><td className="c">Liter</td><td>{v.purpose||''}</td></tr>
    <tr><td>&nbsp;</td><td></td><td></td><td></td><td></td></tr>
    <tr><td>&nbsp;</td><td></td><td></td><td></td><td></td></tr>
   </tbody></table>
  <div className="vch-sign">
   <div className="vch-grp p"><h3>Pemohon</h3><div className="vch-slots">
    <Slot title="Diminta" name={v.requester_name}/>
    <Slot title="Diketahui/diperiksa" sub="(Dept Head / Ka. Site)" name={ap.DEPT?.name} sig={ap.DEPT?.signature}/>
    <Slot title="Diterima" name={v.requester_name}/>
   </div></div>
   <div className="vch-grp l"><h3>Logistik</h3><div className="vch-slots">
    <Slot title="Disetujui" sub="(Dept Head)" name={ap.HEAD?.name} sig={ap.HEAD?.signature}/>
    <Slot title="Diserahkan" sub="(Petugas Gudang)" name={ap.SITE?.name} sig={ap.SITE?.signature}/>
   </div></div>
  </div>
  <div className="vch-foot"><div>{lines}</div><em>Dicetak dari HRB FAST · berlaku s.d. {dateTime(v.expires_at)}</em></div>
 </div>
}

/** Pratinjau lembar dengan skala otomatis agar muat di layar (termasuk HP). */
function Fit({children}:{children:React.ReactNode}){
 const box=useRef<HTMLDivElement>(null),inner=useRef<HTMLDivElement>(null)
 const [k,setK]=useState(1),[h,setH]=useState(0)
 useLayoutEffect(()=>{
  const el=box.current,ch=inner.current;if(!el||!ch)return
  const calc=()=>{const s=Math.min(1,el.clientWidth/1047);setK(s);setH(ch.offsetHeight*s)}
  calc()
  const ro=new ResizeObserver(calc);ro.observe(el);ro.observe(ch)
  return()=>ro.disconnect()
 },[])
 return <div className="vch-fit" ref={box} style={{height:h||undefined}}>
  <div className="vch-scale" ref={inner} style={{transform:`scale(${k})`,width:1047}}>{children}</div></div>
}

export function VoucherModal({requestId,onClose}:{requestId:string;onClose:()=>void}){
 const [v,setV]=useState<VoucherData|null>(null),[err,setErr]=useState(''),[sheet,setSheet]=useState(1)
 useEffect(()=>{
  let live=true;const c=supabase
  if(!c){setErr('Koneksi database belum siap.');return}
  void (async()=>{
   const r=await c.rpc('hrb_v16_voucher',{p_request:requestId})
   if(!live)return
   if(r.error){setErr(r.error.code==='PGRST202'?'SQL HRB_FAST_v0.16 belum dipasang di Supabase. Hubungi Administrator.':fmtErr(r.error));return}
   setV(r.data as VoucherData)
  })()
  return()=>{live=false}
 },[requestId])
 const expired=Boolean(v?.expires_at&&Date.parse(v.expires_at)<=Date.now())
 const root=typeof document==='undefined'?null:document.body
 return <div className="modal-backdrop" role="presentation">
  <div className="modal vch-modal" role="dialog" aria-modal="true" aria-label="Voucher BBM" onKeyDown={e=>{if(e.key==='Escape')onClose()}}>
   <div className="modal-header">
    <div><div className="eyebrow">HRB FAST · VOUCHER BBM</div><h2>{v?('Voucher '+v.voucher_no):'Voucher BBM'}</h2></div>
    <button type="button" className="icon-button" aria-label="Tutup voucher" autoFocus onClick={onClose}><X size={20}/></button>
   </div>
   <div className="modal-body">
    {err&&<div className="error" role="alert"><AlertCircle size={16}/>{err}</div>}
    {!v&&!err&&<p className="rq-empty">Memuat voucher…</p>}
    {v&&<>
     <div className={'vch-state'+(expired?' warn':'')}><ShieldCheck size={18}/>
      <span>{expired?'Masa berlaku persetujuan 24 jam sudah lewat — voucher tidak dapat dipakai mengisi.':'Disetujui final. Berlaku sampai '+dateTime(v.expires_at)+'. Pemakaian tetap diverifikasi saat pengisian.'}</span></div>
     <div className="vch-tabs" role="tablist" aria-label="Pilih lembar">{SHEETS.map(s=>
      <button key={s.n} type="button" role="tab" aria-selected={sheet===s.n} className={sheet===s.n?'on':''} onClick={()=>setSheet(s.n)}>Lembar {s.n} · {s.color} ({s.to})</button>)}</div>
     <Fit><VoucherSheet v={v} sheet={sheet}/></Fit>
    </>}
   </div>
   <div className="modal-footer">
    <button type="button" className="btn outline" onClick={onClose}>Tutup</button>
    <button type="button" className="btn primary" disabled={!v} onClick={()=>window.print()}><Printer size={17}/> Cetak 3 Lembar</button>
   </div>
  </div>
  {v&&root&&createPortal(<div id="vch-print-root" aria-hidden="true">{SHEETS.map(s=><div className="vch-page" key={s.n}><VoucherSheet v={v} sheet={s.n}/></div>)}</div>,root)}
 </div>
}
