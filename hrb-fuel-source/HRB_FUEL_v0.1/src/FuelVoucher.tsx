import { useEffect, useState } from 'react'
import { Printer, QrCode, ShieldCheck, X } from 'lucide-react'

export type VoucherApprovalEvent={
  stage:string; action:string; actor:string; created_at:string; revision:number; liters:number; note:string
}
export type VoucherRecord={
  id:string; status:string; revision:number; unit_label:string; station_label:string;
  requester_name:string; requester_profile_name?:string|null; requester_employee_code?:string|null;
  purpose:string; requested_liters:number; current_liters:number;
  approved_at:string|null; expires_at:string|null; events:VoucherApprovalEvent[]
}
const fmtDate=(s:string|null|undefined)=>{
  if(!s)return '—'
  const d=new Date(s)
  return Number.isNaN(d.getTime())?'—':d.toLocaleString('id-ID',{
    timeZone:'Asia/Makassar',day:'2-digit',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'
  })+' WITA'
}
const fmtLiter=(v:number)=>Number(v).toLocaleString('id-ID',{maximumFractionDigits:2})+' L'
const statusName:Record<string,string>={SITE:'Admin Logistik Site',DEPT:'Atasan Site',HEAD:'Kepala Logistik'}
const qrPayload=(id:string)=>'HRBFAST:VOUCHER:'+id

/** Voucher is a read-only representation of the signed approval already held
 * by the server. QR identifies the request but is NOT an authorization token.
 * Unit QR verification and transaction rules remain server-enforced. */
export function FuelVoucherPreview({voucher,onClose}:{voucher:VoucherRecord;onClose:()=>void}){
 const [qr,setQr]=useState('')
 const [error,setError]=useState('')
 const [clock,setClock]=useState(Date.now())
 useEffect(()=>{
  const interval=window.setInterval(()=>setClock(Date.now()),30000)
  return()=>window.clearInterval(interval)
 },[])
 const expired=!voucher.expires_at||!Number.isFinite(Date.parse(voucher.expires_at))||Date.parse(voucher.expires_at)<=clock
 const validApproval=voucher.status==='APPROVED'&&Boolean(voucher.approved_at)&&Boolean(voucher.expires_at)
 const approvals=(voucher.events||[]).filter(e=>e.action==='APPROVE'&&e.revision===voucher.revision)
 const minutesRemaining=expired?0:Math.max(0,Math.ceil((Date.parse(voucher.expires_at||'')-clock)/60000))
 const remainingLabel=minutesRemaining>=60?Math.floor(minutesRemaining/60)+' jam '+minutesRemaining%60+' menit':minutesRemaining+' menit'
 useEffect(()=>{
  let live=true
  setQr('');setError('')
  void import('qrcode').then(q=>(q.default||q).toDataURL(qrPayload(voucher.id),{
   width:280,margin:2,errorCorrectionLevel:'M'
  })).then(src=>{if(live)setQr(src)})
   .catch(e=>{if(live)setError('QR voucher tidak dapat dibuat: '+String(e instanceof Error?e.message:e))})
  return()=>{live=false}
 },[voucher.id])
 const rows:[string,string][]=[
  ['Nomor voucher / transaksi',voucher.id.toUpperCase()],
  ['Status persetujuan',validApproval?(expired?'Persetujuan kedaluwarsa':'Final disetujui — validasi pemakaian oleh server'):'Belum disetujui final'],
  ['Driver / Operator',voucher.requester_profile_name?.trim()||voucher.requester_name],
  ['ID karyawan',voucher.requester_employee_code||'—'],
  ['Kendaraan / mesin',voucher.unit_label],
  ['Stasiun pengisian',voucher.station_label],
  ['Keperluan',voucher.purpose],
  ['Liter disetujui',fmtLiter(voucher.current_liters)],
  ['Tanggal persetujuan final',fmtDate(voucher.approved_at)],
  ['Batas berlaku (24 jam)',fmtDate(voucher.expires_at)],
  ['Revisi pengajuan',String(voucher.revision)]
 ]
 function printVoucher(){
  if(!qr||!validApproval)return
  const popup=window.open('','_blank','width=850,height=1050')
  if(!popup){setError('Pop-up cetak diblokir. Izinkan pop-up HRB FAST lalu coba lagi.');return}
  popup.opener=null
  try{
   const doc=popup.document
   doc.title='Voucher BBM HRB FAST - '+voucher.id.slice(0,8).toUpperCase()
   const css=doc.createElement('style')
   css.textContent='@page{size:A4 portrait;margin:15mm}*{box-sizing:border-box}body{margin:0;color:#18233d;font:12px Arial,sans-serif}main{max-width:760px;margin:15px auto}header{display:flex;gap:14px;align-items:center;border-bottom:3px solid #0f1e3a;padding-bottom:14px}header img{height:53px;width:53px;object-fit:contain}h1{font-size:22px;margin:0}h2{font-size:13px;margin:22px 0 8px}.subtitle{font-size:11px;color:#475569;margin-top:5px}.state{margin-top:14px;padding:10px 13px;border:1px solid #d9e2f1;background:#f4f6fb;font-weight:700}.expired{border-color:#b45309;color:#9a3412}table{border-collapse:collapse;width:100%;margin:14px 0}td,th{padding:8px;border:1px solid #dbe1ed;text-align:left;vertical-align:top;overflow-wrap:anywhere}td:first-child{width:35%;font-weight:700;background:#f6f8fc}.qr{display:flex;align-items:center;gap:16px;margin-top:15px;border:1px solid #dbe1ed;padding:12px}.qr img{height:128px;width:128px}.note{margin-top:15px;font-size:11px;line-height:1.7;color:#475569}.foot{border-top:1px solid #cbd5e1;margin-top:20px;padding-top:12px;font-size:10px}ul{padding-left:18px}li{margin:5px 0}@media print{main{margin:0}}'
   doc.head.append(css)
   const main=doc.createElement('main')
   const header=doc.createElement('header')
   const logo=doc.createElement('img');logo.src=new URL('/hrb-logo.png',window.location.href).href;logo.alt='PT Hutan Rindang Banua'
   const titleBox=doc.createElement('div')
   const title=doc.createElement('h1');title.textContent='HRB FAST — VOUCHER PENGISIAN BBM'
   const subtitle=doc.createElement('div');subtitle.className='subtitle';subtitle.textContent='PT Hutan Rindang Banua · Dokumen elektronik berdasarkan persetujuan tercatat'
   titleBox.append(title,subtitle);header.append(logo,titleBox);main.append(header)
   const state=doc.createElement('div');state.className='state'+(expired?' expired':'')
   state.textContent=expired?'KEDALUWARSA — TIDAK DAPAT DIGUNAKAN':'DISETUJUI FINAL — penggunaan harus diverifikasi server'
   main.append(state)
   const t=doc.createElement('table')
   for(const [label,value] of rows){const tr=doc.createElement('tr');const a=doc.createElement('td'),b=doc.createElement('td');a.textContent=label;b.textContent=value;tr.append(a,b);t.append(tr)}
   main.append(t)
   const qrBox=doc.createElement('div');qrBox.className='qr'
   const image=doc.createElement('img');image.src=qr;image.alt='QR identitas transaksi voucher'
   const qrLabel=doc.createElement('p');qrLabel.textContent='QR identitas voucher. Berbeda dari QR unit. Tidak berlaku sebagai izin pengisian tanpa pemeriksaan server dan scan QR fisik unit.'
   qrBox.append(image,qrLabel);main.append(qrBox)
   const signTitle=doc.createElement('h2');signTitle.textContent='Riwayat pejabat yang menyetujui'
   main.append(signTitle)
   const ul=doc.createElement('ul')
   for(const a of approvals){const li=doc.createElement('li');li.textContent=(statusName[a.stage]||a.stage)+' — '+a.actor+' — '+fmtDate(a.created_at);ul.append(li)}
   if(!approvals.length){const li=doc.createElement('li');li.textContent='Riwayat tanda tangan tidak tersedia pada daftar pengajuan.';ul.append(li)}
   main.append(ul)
   const note=doc.createElement('div');note.className='note';note.textContent='Maksimum realisasi sesuai liter disetujui, dapat lebih sedikit, tidak boleh lebih banyak. Masa berlaku 24 jam sejak persetujuan final. Voucher yang sudah digunakan/dibatalkan/kedaluwarsa ditolak oleh server. Petugas wajib memindai QR unit resmi saat pengisian.';main.append(note)
   const foot=doc.createElement('div');foot.className='foot';foot.textContent='Dibuat dari data persetujuan HRB FAST pada '+fmtDate(new Date().toISOString())+'. Status pemakaian harus diperiksa kembali pada aplikasi saat pengisian. Dokumen ini tidak menyertakan gambar tanda tangan tersimpan.';main.append(foot)
   doc.body.append(main)
   void Promise.all([image.decode(),logo.decode()]).catch(()=>undefined).then(()=>{popup.focus();popup.print()})
  }catch(e){popup.close();setError('Tidak dapat mencetak voucher: '+String(e instanceof Error?e.message:e))}
 }
 return <div className="modal-backdrop" role="presentation">
  <div className="modal fuel-voucher-modal" role="dialog" aria-modal="true" aria-label="Voucher Pengisian BBM">
   <div className="modal-header">
    <div><div className="eyebrow">HRB FAST · VOUCHER ELEKTRONIK</div><h2>Voucher Pengisian BBM</h2></div>
    <button type="button" className="icon-button" aria-label="Tutup voucher" onClick={onClose}><X size={20}/></button>
   </div>
   <div className="modal-body">
    <div className={'fuel-voucher-status'+(expired?' expired':'')}><ShieldCheck size={19}/>
     <span>{expired?'Kedaluwarsa — tidak bisa digunakan':'Disetujui final · sisa waktu '+remainingLabel+' · status pemakaian diperiksa saat pengisian'}</span>
    </div>
    <div className="fuel-voucher-layout">
     <div className="fuel-voucher-rows">
      {rows.map(([name,value])=><div className="fuel-voucher-row" key={name}><span>{name}</span><strong>{value}</strong></div>)}
     </div>
     <div className="fuel-voucher-qr"><QrCode size={18}/><b>QR Voucher</b>
      {qr?<img src={qr} width={190} height={190} alt="QR identitas transaksi voucher"/>:<span>Menyiapkan QR...</span>}
      <small>Identitas transaksi, bukan QR fisik unit atau token izin pengisian.</small>
     </div>
    </div>
    <h3 className="fuel-voucher-section">Riwayat persetujuan</h3>
    <div className="fuel-voucher-approvals">{approvals.length?approvals.map((a,i)=><div key={i}>
      <strong>{statusName[a.stage]||a.stage}</strong><span>{a.actor} · {fmtDate(a.created_at)}</span>
    </div>):<p>Rincian persetujuan belum tersedia pada data ini.</p>}</div>
    <p className="fuel-voucher-disclaimer">Scan QR unit tetap wajib. Voucher tidak dapat digunakan setelah 24 jam, pembatalan, atau realisasi sebelumnya. Pencetakan tidak mengubah status transaksi maupun stok.</p>
    {error&&<div className="error" role="alert">{error}</div>}
   </div>
   <div className="modal-footer">
    <button type="button" className="btn outline" onClick={onClose}>Tutup</button>
    <button type="button" className="btn primary" disabled={!qr||!validApproval} onClick={printVoucher}><Printer size={17}/> Cetak Voucher</button>
   </div>
  </div>
 </div>
}
