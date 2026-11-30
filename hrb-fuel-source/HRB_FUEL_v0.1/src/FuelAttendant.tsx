import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { CheckCircle2, ClipboardCheck, Fuel, RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react'
import { supabase } from './lib'
import { UnitQrScanner } from './UnitQrScanner'
import { FuelReceiptPanel, type FuelReceiptRecord, formatFuelDate } from './FuelReceipt'

type Approval = {
 id:string; station_id:string; station_label:string; unit_label:string;
 requester_name:string; purpose:string; approved_liters:number;
 approved_at:string; expires_at:string; version:number;
 status:'READY'|'EXPIRED'|'COMPLETED'; actual_liters:number|null;
 tank_id:string|null; completed_at:string|null; can_fill:boolean
}
type Stock = {
 id:string;station_id:string;name:string;code:string;
 capacity_liters:number;available_liters:number|null; initialized:boolean
}
const failText=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String(e.message):String(e)
const dateText=formatFuelDate
const literText=(n:number)=>Number(n).toLocaleString('id-ID',{maximumFractionDigits:2})+' L'

export function FuelAttendantPage({roles}:{roles:string[]}){
 const canComplete=roles.includes('FUEL_ATTENDANT')
 const [rows,setRows]=useState<Approval[]>([])
 const [tanks,setTanks]=useState<Stock[]>([])
 const [page,setPage]=useState(0)
 const [activeFilter,setActiveFilter]=useState<'READY'|'EXPIRED'|'COMPLETED'>('READY')
 const [selected,setSelected]=useState<Approval|null>(null)
 const [qrVerified,setQrVerified]=useState(false)
 const [qrPending,setQrPending]=useState(false)
 const [scanCycle,setScanCycle]=useState(0)
 const [tankId,setTankId]=useState('')
 const [actual,setActual]=useState('')
 const [note,setNote]=useState('')
 const [busy,setBusy]=useState(false)
 const [sending,setSending]=useState(false)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const [receipt,setReceipt]=useState<FuelReceiptRecord|null>(null)
 const [receiptLoading,setReceiptLoading]=useState(false)
 const reload=useCallback(async()=>{
  if(!supabase)return
  setBusy(true);setError('')
  try {
   const [queueResult,tankResult]=await Promise.all([
    supabase.rpc('hrb_v06_queue',{p_offset:page*50}),
    supabase.rpc('hrb_v06_tanks')
   ])
   if(queueResult.error)throw queueResult.error
   if(tankResult.error)throw tankResult.error
   if(!Array.isArray(queueResult.data)||!Array.isArray(tankResult.data))
     throw new Error('Respons antrean pengisian tidak valid')
   setRows(queueResult.data as Approval[])
   setTanks(tankResult.data as Stock[])
  }catch(e){
   setRows([]);setTanks([])
   const code=e&&typeof e==='object'&&'code' in e?String(e.code):''
   setError(code==='PGRST202'?'Modul Pengisian v0.6 belum diaktifkan di Supabase. Administrator perlu menjalankan SQL HRB_FUEL_v0.6_attendant.sql.':failText(e))
  }finally{setBusy(false)}
 },[page])
 useEffect(()=>{void reload()},[reload])
 const shown=rows.filter(r=>r.status===activeFilter)
 const availableTanks=tanks.filter(t=>t.station_id===selected?.station_id&&t.initialized)
 const selectedTank=tanks.find(t=>t.id===tankId)
 const canSave=qrVerified&&selected?.can_fill&&tankId&&selectedTank?.initialized&&
     Number(actual)>0&&Number(actual)<=Number(selected.approved_liters)&&
     Number(actual)<=Number(selectedTank?.available_liters??0)&&
     Number(actual)===Math.round(Number(actual)*100)/100
 async function verifyQr(payload:string){
  if(!supabase||!selected||qrPending)return
  setQrPending(true);setError('');setSuccess('')
  try{
    const result=await supabase.rpc('hrb_v061_verify_unit',{
      p_request:selected.id,p_version:selected.version,p_payload:payload.trim()
    })
    if(result.error){
      if(result.error.code==='PGRST202')throw new Error('SQL verifikasi QR v0.6.1 belum terpasang. Administrator harus memasang HRB_FUEL_v0.6.1_QR_required.sql.')
      throw result.error
    }
    if(result.data!==true)throw new Error('Verifikasi QR belum dikonfirmasi database.')
    setQrVerified(true)
    setSuccess('QR unit telah cocok dengan voucher dan stasiun pengisian. Verifikasi berlaku selama 15 menit untuk transaksi ini.')
  }catch(e){
    setQrVerified(false)
    setScanCycle(i=>i+1)
    setError('Scan tidak diterima: '+failText(e))
  }finally{setQrPending(false)}
 }
 async function openReceipt(requestId:string){
  const client=supabase
  if(!client)return
  setReceiptLoading(true);setReceipt(null)
  try{
   const result=await client.rpc('hrb_v062_receipt',{p_request:requestId})
   if(result.error){
    if(result.error.code==='PGRST202')throw new Error('SQL bukti transaksi v0.6.2 belum dipasang di Supabase.')
    throw result.error
   }
   if(!result.data || typeof result.data!=='object' || result.data.request_id!==requestId){
    throw new Error('Bukti belum ditemukan di ledger stok. Periksa apakah transaksi benar-benar selesai.')
   }
   setReceipt(result.data as FuelReceiptRecord)
  }catch(e){
   setError('Tidak dapat memuat bukti realisasi: '+failText(e))
  }finally{setReceiptLoading(false)}
 }
 async function complete(e:FormEvent){
  e.preventDefault()
  if(!supabase||!canComplete||!selected||!qrVerified||!canSave||sending)return
  if(!window.confirm('Konfirmasi solar aktual '+literText(Number(actual))+' dari tangki '+(selectedTank?.name||'')+' untuk '+selected.unit_label+'? Stok akan berkurang dan transaksi tidak dapat diulang.'))return
  setSending(true);setError('');setSuccess('')
  try{
   const res=await supabase.rpc('hrb_v06_complete',{
    p_request:selected.id,p_version:selected.version,p_tank:tankId,
    p_actual:Number(actual),p_note:note.trim()
   })
   if(res.error)throw res.error
   if(res.data!==true)throw new Error('Database belum mengonfirmasi realisasi pengisian')
   const completedRequestId=selected.id
   setSelected(null);setActual('');setTankId('');setNote('');setQrVerified(false)
   setActiveFilter('COMPLETED')
   setSuccess('Realisasi BBM sudah dikonfirmasi database. Stok dipotong satu kali sesuai liter aktual.')
   await reload()
   await openReceipt(completedRequestId)
  }catch(e){
   // A network timeout may arrive after the server has already committed.
   // Never auto-retry a potentially successful fulfillment.
   setQrVerified(false);setScanCycle(v=>v+1)
   setActiveFilter('COMPLETED')
   await reload()
   setError('Penyelesaian belum dapat dipastikan: '+failText(e)+'. Periksa tab Selesai dan ledger sebelum mencoba scan ulang. Jangan menggandakan transaksi.')
  }
  finally{setSending(false)}
 }
 return <div className="page-content">
  <div className="page-title"><div><div className="eyebrow">FUEL OPERATIONS · V0.6.2</div>
   <h1>Antrean Pengisian BBM</h1>
   <p>Hanya pengajuan yang sudah disetujui Kepala Logistik. Petugas melihat antrean sesuai stasiun tugasnya.</p>
   </div><button className="btn outline" disabled={busy||sending} onClick={()=>void reload()}><RefreshCw size={16}/> Muat ulang</button>
  </div>
  <div className="info-note"><ShieldCheck size={18}/><p>Scan QR Code unit yang terpasang pada kendaraan/mesin wajib dilakukan sebelum realisasi. Hasil scan diverifikasi di database dan berlaku 15 menit. Voucher harus Full Approve dan masih berlaku 24 jam, serta stok cukup.</p></div>
  {error&&<div className="error" role="alert"><AlertTriangle size={17}/>{error}</div>}
  {success&&<div className="notice-banner" role="status"><CheckCircle2 size={17}/>{success}</div>}
  <div className="panel" style={{marginTop:18}}>
   <div style={{display:'flex',gap:9,flexWrap:'wrap',marginBottom:15}}>
    {(['READY','COMPLETED','EXPIRED'] as const).map(k=><button type="button" key={k}
     className={'btn '+(activeFilter===k?'primary':'outline')} onClick={()=>{setActiveFilter(k);setSelected(null)}}>
     {k==='READY'?'Menunggu Pengisian':k==='COMPLETED'?'Selesai':'Kedaluwarsa'} ({rows.filter(r=>r.status===k).length})
    </button>)}
   </div>
   {busy&&<p className="approval-caption">Memuat daftar pengajuan...</p>}
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,300px),1fr))',gap:14}}>
    {shown.map(r=><div key={r.id} className="panel" style={{padding:16,margin:0,boxShadow:'none'}}>
     <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
      <strong style={{fontSize:15}}>{r.unit_label}</strong>
      <span className={'state-tag '+(r.status==='READY'?'on':'off')}>{r.status==='READY'?'Siap diisi':r.status==='COMPLETED'?'Selesai':'Kedaluwarsa'}</span>
     </div>
     <div className="approval-caption">{r.station_label} · {r.requester_name}</div>
     <div style={{fontSize:22,fontWeight:700,margin:'12px 0 3px'}}>{literText(Number(r.approved_liters))}</div>
     <div className="approval-caption">Disetujui: {dateText(r.approved_at)}</div>
     <div className="approval-caption">Berlaku hingga: {dateText(r.expires_at)}</div>
     <div className="approval-caption">Keperluan: {r.purpose}</div>
     {r.status==='COMPLETED'&&<>
      <p><strong>Realisasi:</strong> {literText(Number(r.actual_liters))} · {dateText(r.completed_at)}</p>
      <button type="button" className="btn outline" disabled={receiptLoading||busy} onClick={()=>void openReceipt(r.id)}>
       <ClipboardCheck size={16}/> Lihat / Cetak Bukti
      </button>
     </>}
     {r.status==='READY'&&canComplete&&<button className="btn primary" style={{marginTop:12}}
       disabled={!r.can_fill||sending||busy} onClick={()=>{setSelected(r);setTankId('');setActual('');setNote('');setQrVerified(false);setScanCycle(v=>v+1);setError('');setSuccess('')}}>
      <Fuel size={16}/> Scan QR Unit
     </button>}
    </div>)}
   </div>
   {!shown.length&&!busy&&<p className="approval-caption">
    {activeFilter==='READY'?'Tidak ada pengajuan disetujui yang masih berlaku untuk stasiun tugas Anda.':
     activeFilter==='COMPLETED'?'Belum ada realisasi pengisian di halaman ini.':'Tidak ada pengajuan kedaluwarsa di halaman ini.'}
   </p>}
   <div style={{display:'flex',gap:9,justifyContent:'space-between',alignItems:'center',marginTop:20}}>
     <button className="btn outline" disabled={busy||sending||page===0} onClick={()=>setPage(p=>p-1)}>Sebelumnya</button>
     <span className="approval-caption">Halaman {page+1}</span>
     <button className="btn outline" disabled={busy||sending||rows.length<50} onClick={()=>setPage(p=>p+1)}>Berikutnya</button>
   </div>
  </div>
  {receiptLoading&&<p role="status" className="approval-caption">Mengambil bukti transaksi dari database...</p>}
  {receipt&&<FuelReceiptPanel receipt={receipt} onClose={()=>setReceipt(null)}/>}
  {selected&&!qrVerified&&<div className="panel approval-form" style={{marginTop:18}}>
    <h3>Langkah 1 — Scan QR Code Unit</h3>
    <p>Unit voucher: <strong>{selected.unit_label}</strong> · Stasiun: <strong>{selected.station_label}</strong></p>
    {qrPending?<p className="approval-caption">Memverifikasi QR pada database...</p>:
     <UnitQrScanner key={selected.id+'-'+scanCycle} onDecoded={payload=>void verifyQr(payload)}/>}
    <div style={{display:'flex',gap:9,marginTop:12}}>
      <button type="button" className="btn outline" disabled={qrPending} onClick={()=>setSelected(null)}>Batal</button>
    </div>
   </div>}
  {selected&&qrVerified&&<form className="panel approval-form" style={{marginTop:18}} onSubmit={complete}>
    <h3>Langkah 2 — Realisasi Solar — {selected.unit_label}</h3>
    <div className="info-note" style={{marginBottom:12}}><CheckCircle2 size={18}/><p>QR Code unit sudah diverifikasi. Jika lewat 15 menit, proses akan ditolak dan petugas harus scan ulang.</p></div>
    <p>Stasiun: <strong>{selected.station_label}</strong> · Persetujuan: <strong>{literText(Number(selected.approved_liters))}</strong></p>
    <div className="approval-fields">
      <label>Tangki Pengisian *
        <select required value={tankId} onChange={e=>setTankId(e.target.value)}>
         <option value="">Pilih tangki dengan stok tersedia</option>
         {availableTanks.map(t=><option key={t.id} value={t.id}>{t.name} ({t.code}) — Stok {literText(Number(t.available_liters))}</option>)}
        </select>
      </label>
      <label>Liter aktual *
       <input type="number" required min="0.01" step="0.01" max={Math.min(Number(selected.approved_liters),Number(selectedTank?.available_liters??selected.approved_liters))} value={actual} onChange={e=>setActual(e.target.value)} />
      </label>
      <label>Catatan (opsional)
       <input maxLength={500} value={note} onChange={e=>setNote(e.target.value)} placeholder="Misalnya kondisi pengisian" />
      </label>
    </div>
    {!availableTanks.length&&<div className="error">Tidak ada tangki yang telah memiliki saldo awal pada stasiun ini. Kepala Logistik harus menetapkan saldo awal tangki sebelum realisasi dapat dilakukan.</div>}
    <div style={{display:'flex',gap:9,flexWrap:'wrap',marginTop:12}}>
     <button className="btn primary" disabled={!canSave||sending||busy}><ClipboardCheck size={17}/>{sending?'Menyimpan...':'Selesaikan Pengisian'}</button>
     <button type="button" className="btn outline" disabled={sending} onClick={()=>{setSelected(null);setQrVerified(false)}}>Batal</button>
    </div>
   </form>}
 </div>
}

export function FuelStockOpeningPage(){
 const [tanks,setTanks]=useState<Stock[]>([])
 const [tankId,setTankId]=useState('')
 const [liters,setLiters]=useState('')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const reload=useCallback(async()=>{
  if(!supabase)return
  setBusy(true);setError('')
  try{
   const r=await supabase.rpc('hrb_v06_tanks')
   if(r.error)throw r.error
   if(!Array.isArray(r.data))throw new Error('Respons stok tangki tidak valid')
   setTanks(r.data as Stock[])
  }catch(e){setTanks([]);setError(failText(e))}
  finally{setBusy(false)}
 },[])
 useEffect(()=>{void reload()},[reload])
 const pending=tanks.filter(t=>!t.initialized)
 const chosen=tanks.find(t=>t.id===tankId)
 async function save(e:FormEvent){
  e.preventDefault();if(!supabase||busy||!chosen||chosen.initialized)return
  const initial=Number(liters)
  if(!Number.isFinite(initial)||initial<0||initial>Number(chosen.capacity_liters)||initial!==Math.round(initial*100)/100){setError('Saldo awal harus 0 hingga kapasitas tangki (maksimal dua desimal).');return}
  if(!window.confirm('Tetapkan saldo awal '+literText(initial)+' pada '+chosen.name+'? Penetapan hanya bisa dilakukan sekali dan akan tercatat dalam audit stok.'))return
  setBusy(true);setError('');setNotice('')
  try{
   const r=await supabase.rpc('hrb_v06_open_tank',{p_tank:tankId,p_liters:initial})
   if(r.error)throw r.error
   if(r.data!==true)throw new Error('Database belum mengonfirmasi saldo awal')
   setNotice('Saldo awal tangki tersimpan; petugas dapat memilih tangki ini untuk pengisian.')
   setTankId('');setLiters('');await reload()
  }catch(e){setError(failText(e))}
  finally{setBusy(false)}
 }
 return <div className="page-content">
  <div className="page-title"><div><div className="eyebrow">KONTROL LOGISTIK · V0.6</div><h1>Saldo Awal Tangki</h1>
    <p>Penetapan stok pembukaan satu kali oleh Kepala Logistik, sebelum Petugas Pengisian boleh mencatat realisasi.</p></div>
    <button className="btn outline" disabled={busy} onClick={()=>void reload()}><RefreshCw size={16}/> Muat ulang</button></div>
  <div className="info-note"><ShieldCheck size={18}/><p>Gunakan hasil pengukuran stok fisik yang telah diverifikasi. Penetapan saldo awal tidak dapat ditimpa; stock opname dan koreksi selanjutnya wajib melalui mekanisme terpisah.</p></div>
  {error&&<div className="error" role="alert">{error}</div>}
  {notice&&<div className="notice-banner" role="status">{notice}</div>}
  <form className="panel approval-form" style={{marginTop:18}} onSubmit={save}>
   <h3>Input Saldo Awal</h3>
   <div className="approval-fields">
    <label>Tangki belum diinisialisasi *
      <select required value={tankId} onChange={e=>{setTankId(e.target.value);setLiters('')}}><option value="">Pilih tangki</option>
       {pending.map(t=><option key={t.id} value={t.id}>{t.name} ({t.code}) — Kapasitas {literText(Number(t.capacity_liters))}</option>)}
      </select></label>
    <label>Stok fisik awal (liter) *
     <input type="number" min="0" max={chosen?.capacity_liters} step="0.01" required value={liters} onChange={e=>setLiters(e.target.value)}/>
    </label>
   </div>
   <button className="btn primary" disabled={!tankId||liters===''||busy}><Fuel size={16}/> Simpan Saldo Awal</button>
  </form>
  <div className="panel" style={{marginTop:18}}><h3>Status Saldo Tangki</h3>
   <div className="table-scroll"><table className="data-table"><thead><tr><th>Tangki</th><th>Kapasitas</th><th>Stok tersedia</th><th>Status</th></tr></thead><tbody>
    {tanks.map(t=><tr key={t.id}><td>{t.name} ({t.code})</td><td>{literText(Number(t.capacity_liters))}</td>
     <td>{t.initialized?literText(Number(t.available_liters)):'—'}</td><td>{t.initialized?'Sudah diinisialisasi':'Saldo belum ditetapkan'}</td></tr>)}
    </tbody></table></div>
  </div>
 </div>
}
