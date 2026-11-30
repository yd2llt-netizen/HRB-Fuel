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
 movement_id:string|null; can_reverse:boolean; is_reversed:boolean
 reversal_reason:string|null; reversed_at:string|null
 balance_before:number; balance_after:number; request_id:string|null
 site_id:string; site_name:string; tank_id:string; tank_code:string; tank_name:string
 station_name:string; unit_id:string|null; unit_label:string|null
 unit_code:string|null; registration_plate:string|null
 driver_name:string|null; driver_employee_code:string|null
 recorded_by:string; actual_liters:number|null; approved_liters:number|null
 reference_no:string|null; movement_note:string|null
 counterparty_tank_name:string|null; description:string
}
type Summary = {
 transaction_count:number; fill_count:number; opening_liters:number
 receipt_liters:number; fill_liters:number; transfer_in_liters:number
 transfer_out_liters:number; opname_net_liters:number; reversal_in_liters:number; reversal_out_liters:number
 reversal_count:number; net_ledger_delta_liters:number
}
type Report = {
 tanks:TankChoice[]; transactions:StockMovement[]
 summary:Summary; current_balance_liters:number
}
type Action = ''|'OPENING'|'RECEIPT'|'FILL'|'TRANSFER_OUT'|'TRANSFER_IN'|'OPNAME'|'REVERSAL_OUT'|'REVERSAL_IN'
const actionNames:Record<string,string>={
 OPENING:'Saldo awal',RECEIPT:'Penerimaan solar',FILL:'Pengisian ke unit',
 TRANSFER_OUT:'Transfer keluar',TRANSFER_IN:'Transfer masuk',OPNAME:'Penyesuaian opname',
 REVERSAL_OUT:'Reversal keluar',REVERSAL_IN:'Reversal masuk'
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
 const [reverseTarget,setReverseTarget]=useState<StockMovement|null>(null)
 const [reverseReason,setReverseReason]=useState('')
 const [reversing,setReversing]=useState(false)
 const [reversalNotice,setReversalNotice]=useState('')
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
 async function submitReversal(){
  const client=supabase
  const target=reverseTarget
  const reason=reverseReason.trim()
  if(!client||!target||!target.movement_id||target.can_reverse!==true||reversing)return
  if(reason.length<5||reason.length>500){setError('Alasan reversal wajib berisi 5–500 karakter.');return}
  if(!window.confirm('Konfirmasi reversal '+(actionNames[target.action]||target.action)+' '+fmt(Math.abs(target.delta_liters))+' L? Sistem akan mencatat mutasi pembalik tanpa menghapus transaksi asli.'))return
  setReversing(true);setError('');setReversalNotice('')
  try{
   const result=await client.rpc('hrb_v0731_reverse_movement',{
    p_movement:target.movement_id,p_reason:reason
   })
   if(result.error)throw result.error
   if(result.data!==true)throw new Error('Server tidak mengonfirmasi reversal')
   setReverseTarget(null);setReverseReason('')
   setReversalNotice('Reversal tercatat dalam audit. Saldo tangki diperbarui; transaksi asli tetap tersedia.')
   setPage(0)
   setRefreshToken(n=>n+1)
  }catch(e){
   setError(errorCode(e)==='PGRST202'
    ?'SQL HRB_FUEL_v0.7.3.1_reversal.sql belum aktif di Supabase.'
    :'Reversal belum dapat dipastikan: '+errorMessage(e)+'. Muat ulang dan cek ledger sebelum mencoba kembali.')
  }finally{setReversing(false)}
 }
 return <section className={'fuel-ledger-dashboard '+(mode==='home'?'fuel-ledger-home':'')}>
  <div className="fuel-ledger-heading">
   <div>
    <div className="eyebrow">HRB FUEL · MUTASI SOLAR · V0.7.3</div>
    <h2>{mode==='home'?'Dashboard Keluar–Masuk Solar':'Laporan Detail Mutasi Solar'}</h2>
    <p>Data transaksi nyata dari ledger: pengisian kendaraan, penerimaan, transfer, saldo awal, dan stock opname.</p>
   </div>
   <button type="button" className="btn outline" disabled={loading}
    onClick={()=>setRefreshToken(n=>n+1)}><RefreshCw size={16}/> Muat ulang</button>
  </div>
  {error&&<div className="error" role="alert"><AlertCircle size={17}/>{error}</div>}
  {reversalNotice&&<div className="notice-banner" role="status">{reversalNotice}</div>}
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
     {Object.entries(actionNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}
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
     <span><ArrowDownLeft size={15}/> Penerimaan supplier</span>
     <strong>{fmt(summary?.receipt_liters)} <small>L</small></strong><small>Sesuai filter transaksi</small>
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
     <span>Reversal tercatat</span>
     <strong>{fmt(summary?.reversal_count)}</strong>
     <small>Keluar {fmt(summary?.reversal_out_liters)} L · Masuk {fmt(summary?.reversal_in_liters)} L</small>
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
      <th>Saldo Sebelum</th><th>Saldo Sesudah</th><th>Petugas / Referensi</th><th>Aksi</th>
     </tr></thead>
     <tbody>{rows.map(r=><tr key={r.ledger_id}>
      <td>{dateWita(r.occurred_at)}</td>
      <td>
       <span className={'fuel-ledger-pill '+(r.delta_liters<0?'out':'in')}>{actionNames[r.action]||r.action}</span>
       {r.is_reversed&&['RECEIPT','TRANSFER_OUT','TRANSFER_IN'].includes(r.action)&&
        <div className="fuel-reversed-tag">Direversal</div>}
      </td>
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
       {r.action.startsWith('REVERSAL_')&&r.reversal_reason&&
        <div className="fuel-ledger-reason"><strong>Alasan:</strong> {r.reversal_reason}</div>}
       {r.is_reversed&&['RECEIPT','TRANSFER_IN','TRANSFER_OUT'].includes(r.action)&&r.reversed_at&&
        <div className="approval-caption">Direversal: {dateWita(r.reversed_at)}</div>}
      </td>
      <td>
       {r.can_reverse===true&&r.movement_id
        ?<button type="button" className="btn outline fuel-reversal-action"
           onClick={()=>{setError('');setReverseTarget(r);setReverseReason('');setReversalNotice('')}}
           disabled={reversing}>Reversal</button>
        :r.is_reversed&&['RECEIPT','TRANSFER_OUT','TRANSFER_IN'].includes(r.action)
         ?<span className="approval-caption" title={r.reversal_reason||''}>Sudah direversal</span>
         :<span className="approval-caption">—</span>}
      </td>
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
   <p className="fuel-ledger-disclaimer">Pembatalan penerimaan dan transfer yang sudah diposting dilakukan melalui tombol Reversal (Kepala Logistik/Admin Logistik Site sesuai site). Transaksi FILL, saldo awal, dan stock opname tidak dapat direversal lewat fitur ini.</p>
   <p className="fuel-ledger-disclaimer">Saldo sebelum/sesudah diambil dari setiap baris ledger tangki. Pemindahan solar antar dua tangki menghasilkan dua baris mutasi, bukan pengisian kendaraan. Semua angka berdasarkan transaksi aktual, tidak mengubah saldo.</p>
  </>}
 {reverseTarget&&<div className="modal-backdrop" role="presentation">
   <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reversal-heading">
    <div className="modal-header">
     <div><div className="eyebrow">HRB FUEL · AUDIT PERSEDIAAN</div><h2 id="reversal-heading">Reversal Transaksi Solar</h2></div>
     <button type="button" className="btn outline" disabled={reversing} onClick={()=>{setReverseTarget(null);setReverseReason('');setError('')}}>Tutup</button>
    </div>
    <form onSubmit={e=>{e.preventDefault();void submitReversal()}}>
     <div className="modal-body">
      <p><strong>{actionNames[reverseTarget.action]||reverseTarget.action}</strong> · {reverseTarget.site_name} / {reverseTarget.tank_name}</p>
      <p>{fmt(Math.abs(reverseTarget.delta_liters))} L · Referensi: {reverseTarget.reference_no||'—'}</p>
      <div className="info-note"><AlertCircle size={18}/><p>Reversal membuat mutasi balik dan jejak audit, tidak menghapus histori. Diblokir jika stok tujuan tidak mencukupi, tangki asal melewati kapasitas, ada opname tertunda, atau transaksi sudah pernah direversal. Tidak berlaku untuk BBM yang sudah diisi ke kendaraan.</p></div>
      <label className="form-field" style={{display:'grid',gap:8,marginTop:16}}>
       Alasan reversal (wajib, 5–500 karakter)
       <textarea rows={4} required minLength={5} maxLength={500} disabled={reversing} value={reverseReason} onChange={e=>setReverseReason(e.target.value)} placeholder="Contoh: Duplikasi pencatatan nomor DO, dengan bukti dari supplier..."/>
      </label>
      {error&&<div role="alert" className="error">{error}</div>}
     </div>
     <div className="modal-footer">
      <button type="button" className="btn outline" disabled={reversing} onClick={()=>{setReverseTarget(null);setReverseReason('');setError('')}}>Kembali</button>
      <button type="submit" className="btn primary" disabled={reversing||reverseReason.trim().length<5||reverseReason.trim().length>500}>{reversing?'Memproses...':'Konfirmasi Reversal'}</button>
     </div>
    </form>
   </div>
  </div>}
 </section>
}
