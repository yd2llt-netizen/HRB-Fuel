import './stock-ledger.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, ArrowDownLeft, ArrowUpRight, Database, RefreshCw, Truck } from 'lucide-react'
import { supabase } from './lib'

type TankChoice = {
 id:string; tank_code:string; tank_name:string; station_id:string; station_name:string
 site_id:string; site_name:string; available_liters:number|null; minimum_stock_liters:number
 initialized:boolean
}
type StockMovement = {
 ledger_id:number; occurred_at:string; action:string; delta_liters:number
 balance_before:number; balance_after:number; request_id:string|null
 site_id:string; site_name:string; tank_id:string; tank_code:string; tank_name:string
 station_name:string; unit_id:string|null; unit_label:string|null
 unit_code:string|null; registration_plate:string|null
 driver_name:string|null; driver_employee_code:string|null
 recorded_by:string; actual_liters:number|null; approved_liters:number|null
 reference_no:string|null; movement_note:string|null
 counterparty_tank_name:string|null; description:string
 inventory_id?:string|null; reversal_id?:string|null; reversal_status?:'PENDING'|'APPROVED'|'REJECTED'|null
 reversal_reason?:string|null; reversal_evidence?:string|null; reversal_decision_note?:string|null
 can_request_reversal?:boolean; can_decide_reversal?:boolean
}
type Summary = {
 transaction_count:number; fill_count:number; opening_liters:number
 receipt_liters:number; fill_liters:number; transfer_in_liters:number
 transfer_out_liters:number; opname_net_liters:number; receipt_reversal_liters?:number
}
type Report = {
 tanks:TankChoice[]; transactions:StockMovement[]
 summary:Summary; current_balance_liters:number
}
type Action = ''|'OPENING'|'RECEIPT'|'FILL'|'TRANSFER_OUT'|'TRANSFER_IN'|'OPNAME'|'RECEIPT_REVERSAL'
const actionNames:Record<string,string>={
 OPENING:'Saldo awal',RECEIPT:'Penerimaan solar',FILL:'Pengisian ke unit',
 TRANSFER_OUT:'Transfer keluar',TRANSFER_IN:'Transfer masuk',OPNAME:'Penyesuaian opname',RECEIPT_REVERSAL:'Reversal penerimaan'
}
const fmt=(n:number|null|undefined)=>Number(n??0).toLocaleString('id-ID',{maximumFractionDigits:2})
const dateWita=(s:string)=>new Date(s).toLocaleString('id-ID',{
 timeZone:'Asia/Makassar',year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit'
})+' WITA'
const errorMessage=(e:unknown)=>{
 if(e&&typeof e==='object'&&'message' in e)return String(e.message)
 return String(e)
}
const errorCode=(e:unknown)=>e&&typeof e==='object'&&'code' in e?String(e.code):''
const validReport=(data:unknown):data is Report=>{
 if(!data||typeof data!=='object')return false
 const obj=data as Partial<Report>
 return Array.isArray(obj.transactions)&&Array.isArray(obj.tanks)&&
  !!obj.summary&&typeof obj.summary.transaction_count==='number'&&
  typeof obj.current_balance_liters==='number'
}

/**
 * v0.7.3 — Same read-only server endpoint for Admin Site homepage and
 * detailed Inventory page. Never calculate balances from incomplete client pages.
 */
export function StockLedgerDashboard({mode='full'}:{mode?:'home'|'full'}){
 const [site,setSite]=useState('')
 const [tank,setTank]=useState('')
 const [from,setFrom]=useState('')
 const [to,setTo]=useState('')
 const [action,setAction]=useState<Action>('')
 const [page,setPage]=useState(0)
 const [report,setReport]=useState<Report|null>(null)
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState('')
 const [refreshToken,setRefreshToken]=useState(0)
 const [reversal,setReversal]=useState<{row:StockMovement;kind:'request'|'approve'|'reject';id:string}|null>(null)
 const [reason,setReason]=useState('')
 const [evidence,setEvidence]=useState('')
 const [saving,setSaving]=useState(false)
 const busy=useRef(false)
 const [reversalError,setReversalError]=useState('')
 const [notice,setNotice]=useState('')
 const requestSeq=useRef(0)
 const pageSize=25

 const load=useCallback(async()=>{
  const request=++requestSeq.current
  const client=supabase
  setLoading(true);setError('');setReport(null)
  if(!client){
   setError('Koneksi Supabase tidak tersedia. Periksa konfigurasi aplikasi.')
   setLoading(false)
   return
  }
  try{
   const result=await client.rpc('hrb_v073_stock_report',{
    p_site:site||null,p_tank:tank||null,p_from:from||null,p_to:to||null,
    p_action:action||null,p_offset:page*pageSize,p_limit:pageSize
   })
   if(request!==requestSeq.current)return
   if(result.error)throw result.error
   if(!validReport(result.data))throw new Error('Respons laporan mutasi tidak lengkap')
   setReport(result.data)
  }catch(e){
   if(request!==requestSeq.current)return
   setError(errorCode(e)==='PGRST202'
    ?'SQL HRB_FUEL_v0.7.3_stock_report.sql belum terpasang di Supabase atau cache API belum diperbarui.'
    :'Laporan stok belum dapat dimuat: '+errorMessage(e))
  }finally{if(request===requestSeq.current)setLoading(false)}
 },[site,tank,from,to,action,page,refreshToken])
 useEffect(()=>{void load();return()=>{requestSeq.current++}},[load])

 const choices=report?.tanks??[]
 const sites=Array.from(new Map(choices.map(t=>[t.site_id,{id:t.site_id,name:t.site_name}])).values())
   .sort((a,b)=>a.name.localeCompare(b.name,'id'))
 const siteTanks=choices.filter(t=>!site||t.site_id===site)
 const summary=report?.summary
 const pageCount=Number(summary?.transaction_count??0)
 const rows=report?.transactions??[]
 const appliedFilters=Boolean(site||tank||from||to||action)
 const updateSite=(value:string)=>{setSite(value);setTank('');setPage(0)}
 const updateTank=(value:string)=>{setTank(value);setPage(0)}
 const updateFrom=(value:string)=>{setFrom(value);setPage(0)}
 const updateTo=(value:string)=>{setTo(value);setPage(0)}
 const updateAction=(value:Action)=>{setAction(value);setPage(0)}
 function openReversal(row:StockMovement,kind:'request'|'approve'|'reject'){
  setReason('');setEvidence('');setReversalError('');setNotice('');
  setReversal({row,kind,id:crypto.randomUUID()})
 }
 async function submitReversal(){
  const selected=reversal;const client=supabase
  if(!selected||!client||busy.current)return
  const {row,kind,id}=selected
  if(kind==='request'&&(!row.can_request_reversal||!row.inventory_id||reason.trim().length<5||evidence.trim().length<3))return
  if(kind!=='request'&&(!row.can_decide_reversal||!row.reversal_id||(kind==='reject'&&reason.trim().length<5)))return
  if(!window.confirm(kind==='approve'?'Setujui reversal '+fmt(row.delta_liters)+' L? Saldo tangki akan berkurang.':kind==='request'?'Ajukan pembatalan penerimaan? Saldo tidak berubah sebelum disetujui.':'Tolak pembatalan penerimaan?'))return
  busy.current=true;setSaving(true);setReversalError('');setNotice('')
  try{
   const result=kind==='request'
    ?await client.rpc('hrb_v074_request_reversal',{p_id:id,p_movement:row.inventory_id,p_reason:reason.trim(),p_evidence:evidence.trim()})
    :await client.rpc('hrb_v074_decide_reversal',{p_id:row.reversal_id,p_approve:kind==='approve',p_note:reason.trim()})
   if(result.error)throw result.error
   if(result.data!==(kind==='request'?id:true))throw new Error('Keputusan belum terkonfirmasi')
   setReversal(null);setNotice(kind==='request'?'Pengajuan reversal dikirim. Stok belum berubah.':kind==='approve'?'Reversal disetujui. Ledger dan saldo telah diperbarui.':'Pengajuan reversal ditolak.')
   setRefreshToken(n=>n+1)
  }catch(e){
   const fullMessage=errorMessage(e)
   const code=errorCode(e)
   setReversalError(
    'Keputusan belum berhasil: '+fullMessage+
    (code?' (Kode: '+code+')':'')+
    '. Saldo tidak dinyatakan berubah. Periksa histori dan kondisi saldo sebelum mencoba lagi.'
   )
  }
  finally{busy.current=false;setSaving(false)}
 }
 const supportsReversal=typeof summary?.receipt_reversal_liters==='number'
 return <section className={'fuel-ledger-dashboard '+(mode==='home'?'fuel-ledger-home':'')}>
  <div className="fuel-ledger-heading">
   <div>
    <div className="eyebrow">HRB FAST · MUTASI SOLAR · V0.7.4</div>
    <h2>{mode==='home'?'Dashboard Keluar–Masuk Solar':'Laporan Detail Mutasi Solar'}</h2>
    <p>Data transaksi nyata dari ledger: pengisian kendaraan, penerimaan, transfer, saldo awal, dan stock opname.</p>
   </div>
   <button type="button" className="btn outline" disabled={loading}
    onClick={()=>setRefreshToken(n=>n+1)}><RefreshCw size={16}/> Muat ulang</button>
  </div>
  {error&&<div className="error" role="alert"><AlertCircle size={17}/>{error}</div>}
  {notice&&<div role="status" className="notice-banner">{notice}</div>}
  {reversal&&<div className="modal-backdrop" role="presentation">
   <div className="modal fuel-reversal-modal" role="dialog" aria-modal="true" aria-labelledby="reversal-dialog-title">
    <div className="modal-header">
     <div>
      <div className="eyebrow">HRB FAST · KONTROL PERSEDIAAN</div>
      <h2 id="reversal-dialog-title">{reversal.kind==='request'?'Ajukan Cancel / Reversal':reversal.kind==='approve'?'Setujui Reversal Penerimaan':'Tolak Reversal Penerimaan'}</h2>
     </div>
     <button type="button" className="btn outline" disabled={saving}
      onClick={()=>{setReversal(null);setReversalError('');setRefreshToken(n=>n+1)}}>Tutup</button>
    </div>
    <form onSubmit={e=>{e.preventDefault();void submitReversal()}}>
     <div className="modal-body">
      <div className="fuel-reversal-overview">
       <div><small>Site / Tangki</small><strong>{reversal.row.site_name} · {reversal.row.tank_name}</strong></div>
       <div><small>Referensi penerimaan</small><strong>{reversal.row.reference_no||'—'}</strong></div>
       <div><small>Jumlah penerimaan</small><strong>{fmt(Math.abs(reversal.row.delta_liters))} L</strong></div>
       <div><small>Status</small><strong>{reversal.row.reversal_status==='PENDING'?'Menunggu keputusan':reversal.row.reversal_status||'Aktif'}</strong></div>
      </div>
      {reversal.kind!=='request'&&<div className="fuel-reversal-evidence">
       <p><strong>Alasan pengajuan:</strong> {reversal.row.reversal_reason||'Belum tersedia'}</p>
       <p><strong>Referensi bukti:</strong> {reversal.row.reversal_evidence||'Belum tersedia'}</p>
      </div>}
      <div className="info-note"><AlertCircle size={18}/>
       <p>{reversal.kind==='approve'
        ?'Persetujuan akan membuat mutasi pembalik dan mengurangi saldo solar hanya jika database memvalidasi saldo, ledger dan histori. Transaksi asli tetap tercatat.'
        :reversal.kind==='reject'
         ?'Penolakan tidak mengubah saldo tangki. Catatan penolakan akan disimpan dalam audit.'
         :'Permintaan tidak langsung mengubah saldo. Kepala Logistik harus memberikan keputusan terlebih dahulu.'}</p>
      </div>
      <label className="form-field fuel-reversal-field">
       <span>{reversal.kind==='request'?'Alasan pembatalan (wajib)':reversal.kind==='reject'?'Alasan penolakan (wajib)':'Catatan keputusan (opsional)'}</span>
       <textarea autoFocus value={reason} minLength={reversal.kind==='approve'?undefined:5}
        maxLength={500} rows={3} disabled={saving}
        placeholder={reversal.kind==='approve'?'Catatan tambahan untuk histori keputusan (opsional)':'Jelaskan alasan agar mudah diaudit'}
        onChange={e=>setReason(e.target.value)}/>
      </label>
      {reversal.kind==='request'&&<label className="form-field fuel-reversal-field">
       <span>Nomor dokumen / referensi bukti (wajib)</span>
       <input value={evidence} minLength={3} maxLength={500} disabled={saving}
        onChange={e=>setEvidence(e.target.value)} placeholder="Nomor dokumen yang dapat diverifikasi"/>
      </label>}
      {reversalError&&<div role="alert" className="error fuel-reversal-alert"><AlertCircle size={18}/>{reversalError}</div>}
     </div>
     <div className="modal-footer">
      <button type="button" className="btn outline" disabled={saving}
       onClick={()=>{setReversal(null);setReversalError('');setRefreshToken(n=>n+1)}}>Kembali</button>
      <button type="submit" className="btn primary"
       disabled={saving||(reversal.kind!=='approve'&&reason.trim().length<5)||(reversal.kind==='request'&&evidence.trim().length<3)}>
       {saving?'Memproses keputusan...':reversal.kind==='request'?'Kirim pengajuan':reversal.kind==='approve'?'Konfirmasi Setujui Reversal':'Konfirmasi Tolak'}
      </button>
     </div>
    </form>
   </div>
  </div>}
  <div className="fuel-ledger-filters" aria-label="Filter laporan stok">
   <label>Site pengisian
    <select value={site} disabled={loading&&!report} onChange={e=>updateSite(e.target.value)}>
     <option value="">Semua site yang diizinkan</option>
     {sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
   </label>
   <label>Tangki solar
    <select value={tank} disabled={loading&&!report} onChange={e=>updateTank(e.target.value)}>
     <option value="">Semua tangki</option>
     {siteTanks.map(t=><option key={t.id} value={t.id}>{t.site_name} · {t.tank_name} ({t.tank_code})</option>)}
    </select>
   </label>
   <label>Jenis transaksi
    <select value={action} onChange={e=>updateAction(e.target.value as Action)}>
     <option value="">Semua jenis</option>
     {Object.entries(actionNames).filter(([value])=>value!=='RECEIPT_REVERSAL'||supportsReversal||action==='RECEIPT_REVERSAL').map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select>
   </label>
   <label>Dari tanggal (WITA)
    <input type="date" value={from} max={to||undefined} onChange={e=>updateFrom(e.target.value)}/>
   </label>
   <label>Sampai tanggal (WITA)
    <input type="date" value={to} min={from||undefined} onChange={e=>updateTo(e.target.value)}/>
   </label>
   {appliedFilters&&<button type="button" className="btn outline" onClick={()=>{
    setSite('');setTank('');setFrom('');setTo('');setAction('');setPage(0)
   }}>Reset filter</button>}
  </div>
  {loading&&<div className="fuel-ledger-loading" role="status"><RefreshCw size={19} className="spin"/> Memuat transaksi dan saldo aktual...</div>}
  {report&&!loading&&<>
   <div className="fuel-ledger-metrics">
    <article className="fuel-ledger-metric">
     <span>Saldo solar saat ini</span><strong>{fmt(report.current_balance_liters)} <small>L</small></strong>
     <small>Saldo aktual semua tangki dalam cakupan site/tangki; tidak mengikuti filter tanggal</small>
    </article>
    <article className="fuel-ledger-metric">
     <span><ArrowDownLeft size={15}/> Penerimaan supplier (bruto)</span>
     <strong>{fmt(summary?.receipt_liters)} <small>L</small></strong><small>Sesuai filter transaksi</small>
     {supportsReversal&&<small>Reversal: {fmt(summary?.receipt_reversal_liters)} L · bersih: {fmt(Number(summary?.receipt_liters||0)-Number(summary?.receipt_reversal_liters||0))} L</small>}
    </article>
    <article className="fuel-ledger-metric">
     <span><Truck size={15}/> Pengisian kendaraan/mesin</span>
     <strong>{fmt(summary?.fill_liters)} <small>L</small></strong><small>{fmt(summary?.fill_count)} kali pengisian</small>
    </article>
    <article className="fuel-ledger-metric">
     <span><ArrowUpRight size={15}/> Transfer keluar</span>
     <strong>{fmt(summary?.transfer_out_liters)} <small>L</small></strong>
     <small>Transfer masuk {fmt(summary?.transfer_in_liters)} L</small>
    </article>
    <article className="fuel-ledger-metric">
     <span>Penyesuaian opname bersih</span>
     <strong>{fmt(summary?.opname_net_liters)} <small>L</small></strong><small>Angka bisa negatif</small>
    </article>
    <article className="fuel-ledger-metric">
     <span>Total baris mutasi</span>
     <strong>{fmt(summary?.transaction_count)}</strong><small>Termasuk saldo awal & dua sisi transfer</small>
    </article>
   </div>
   <div className="fuel-ledger-table-heading">
    <div><h3>Rincian Setiap Transaksi</h3><p className="approval-caption">Urutan terbaru. Nama driver dari profil/pengajuan, bukan dari catatan bebas.</p></div>
    <span>{fmt(summary?.transaction_count)} mutasi dalam filter</span>
   </div>
   <div className="table-scroll fuel-ledger-scroll">
    <table className="data-table fuel-ledger-table">
     <thead><tr>
      <th>Waktu</th><th>Jenis</th><th>Site / Tangki</th><th>Unit / Nomor Polisi</th>
      <th>Nama Driver</th><th>Masuk</th><th>Keluar</th>
      <th>Saldo Sebelum</th><th>Saldo Sesudah</th><th>Petugas / Referensi</th>{supportsReversal&&<th>Cancel / Reversal</th>}
     </tr></thead>
     <tbody>{rows.map(r=><tr key={r.ledger_id}>
      <td>{dateWita(r.occurred_at)}</td>
      <td><span className={'fuel-ledger-pill '+(r.delta_liters<0?'out':'in')}>{actionNames[r.action]||r.action}</span></td>
      <td><strong>{r.site_name}</strong><div className="approval-caption">{r.tank_name} · {r.tank_code}</div></td>
      <td>{r.action==='FILL'
       ?<><strong>{r.unit_code||r.unit_label||'Unit tidak tersedia'}</strong>
         {r.registration_plate&&<div className="approval-caption">Nopol: {r.registration_plate}</div>}</>
       :r.counterparty_tank_name
        ?<span className="approval-caption">Tangki terkait: {r.counterparty_tank_name}</span>
        :<span className="approval-caption">—</span>}</td>
      <td>{r.action==='FILL'?<><strong>{r.driver_name||'Belum tercatat'}</strong>
       {r.driver_employee_code&&<div className="approval-caption">{r.driver_employee_code}</div>}</>:'—'}</td>
      <td className="fuel-ledger-positive">{Number(r.delta_liters)>0?'+'+fmt(r.delta_liters)+' L':'—'}</td>
      <td className="fuel-ledger-negative">{Number(r.delta_liters)<0?fmt(-Number(r.delta_liters))+' L':'—'}</td>
      <td>{fmt(r.balance_before)} L</td>
      <td><strong>{fmt(r.balance_after)} L</strong></td>
      <td>{r.recorded_by}
       <div className="approval-caption">{r.reference_no||(
        r.action==='FILL'&&r.request_id?'Voucher '+r.request_id.slice(0,8).toUpperCase()
        :r.description||'—'
       )}</div>
      </td>
      {supportsReversal&&<td>
       {r.action==='RECEIPT'||r.action==='RECEIPT_REVERSAL'?<>
        <div className="approval-caption">{r.reversal_status==='APPROVED'?'Dibatalkan / Reversed':r.reversal_status==='PENDING'?'Menunggu Kepala Logistik':r.reversal_status==='REJECTED'?'Ditolak':'Aktif'}</div>
        {r.reversal_reason&&<div className="approval-caption">Alasan: {r.reversal_reason}</div>}
        {r.reversal_evidence&&<div className="approval-caption">Bukti: {r.reversal_evidence}</div>}
        {r.reversal_decision_note&&<div className="approval-caption">Keputusan: {r.reversal_decision_note}</div>}
        {r.can_request_reversal&&<button type="button" className="btn outline" disabled={saving||!!reversal} onClick={()=>openReversal(r,'request')}>Cancel / Reversal</button>}
        {r.can_decide_reversal&&<div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
         <button type="button" className="btn primary" disabled={saving||!!reversal} onClick={()=>openReversal(r,'approve')}>Setujui Reversal</button>
         <button type="button" className="btn outline" disabled={saving||!!reversal} onClick={()=>openReversal(r,'reject')}>Tolak</button>
        </div>}
       </>:'—'}
      </td>}
     </tr>)}</tbody>
    </table>
   </div>
   {rows.length===0&&<p className="fuel-ledger-empty"><Database size={20}/> Belum ada mutasi stok yang cocok dengan filter. Pengajuan yang belum direalisasikan tidak dihitung sebagai solar keluar.</p>}
   <div className="fuel-ledger-pagination">
    <span>Menampilkan {pageCount===0?0:page*pageSize+1}–{Math.min((page+1)*pageSize,pageCount)} dari {fmt(pageCount)} baris</span>
    <div>
     <button type="button" className="btn outline" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Sebelumnya</button>
     <span>Halaman {page+1}</span>
     <button type="button" className="btn outline" disabled={(page+1)*pageSize>=pageCount} onClick={()=>setPage(p=>p+1)}>Berikutnya</button>
    </div>
   </div>
   <p className="fuel-ledger-disclaimer">Saldo sebelum/sesudah diambil dari setiap baris ledger tangki. Pemindahan solar antar dua tangki menghasilkan dua baris mutasi, bukan pengisian kendaraan. Reversal adalah koreksi administratif, bukan pengeluaran solar fisik. Pengajuan tidak mengubah stok sebelum disetujui.</p>
  </>}
 </section>
}
