import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertCircle, ArrowLeftRight, CheckCircle2, ClipboardCheck, Database, RefreshCw, Truck } from 'lucide-react'
import { supabase } from './lib'
import { StockLedgerDashboard } from './StockLedgerDashboard'

type Tank={
 id:string;tank_code:string;tank_name:string;station_id:string;station_name:string;
 site_id:string;site_name:string;capacity_liters:number;minimum_stock_liters:number;
 available_liters:number|null;ledger_total:number;reconciliation_diff:number|null;
 opname_interval_days:number|null;next_opname_due:string|null;
 initialized:boolean;can_post:boolean;can_propose:boolean
}
type Movement={
 id:string;kind:'RECEIPT'|'TRANSFER'|'OPNAME';source_tank_id:string|null;
 destination_tank_id:string;source_tank_name:string|null;destination_tank_name:string;
 liters:number;reference_no:string;note:string;occurred_at:string;actor_name:string
}
type Opname={
 id:string;tank_id:string;tank_name:string;station_name:string;site_id:string;
 recorded_liters:number;physical_liters:number;reason:string;
 status:'PENDING'|'APPROVED'|'REJECTED';proposed_at:string;decided_at:string|null;
 decision_note:string|null;proposed_by_name:string;decided_by_name:string|null;
 can_decide:boolean
}
type Inventory={tanks:Tank[];movements:Movement[];opnames:Opname[]}
type Tab='ledger'|'overview'|'receive'|'transfer'|'opname'|'rules'
const empty:Inventory={tanks:[],movements:[],opnames:[]}
const num=(v:number|null|undefined)=>Number(v??0).toLocaleString('id-ID',{maximumFractionDigits:2})
const dt=(s:string|null)=>s?new Date(s).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'}):'—'
const errText=(e:unknown)=>{
 if(e&&typeof e==='object'){
   const x=e as Record<string,unknown>
   return [x.message,x.details,x.hint].filter(v=>typeof v==='string'&&v).join(' | ')||'Kesalahan data inventaris'
 }
 return String(e)
}
const literValid=(v:string)=>v.trim()!==''&&Number.isFinite(Number(v))&&Number(v)>0&&Number(v)===Math.round(Number(v)*100)/100
const opnameValid=(v:string)=>v.trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)===Math.round(Number(v)*100)/100

export function FuelInventoryPage({onOpenStockOpening,canOpenStockOpening}:{onOpenStockOpening:()=>void;canOpenStockOpening:boolean}){
 const [records,setRecords]=useState<Inventory>(empty)
 const [loading,setLoading]=useState(true)
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const [tab,setTab]=useState<Tab>('ledger')
 const [search,setSearch]=useState('')
 const [tank,setTank]=useState('')
 const [destination,setDestination]=useState('')
 const [liters,setLiters]=useState('')
 const [reference,setReference]=useState('')
 const [note,setNote]=useState('')
 const [physical,setPhysical]=useState('')
 const [reason,setReason]=useState('')
 const [frequency,setFrequency]=useState('30')
 const [decisionNotes,setDecisionNotes]=useState<Record<string,string>>({})
 const pendingId=useRef<string|null>(null)

 const load=useCallback(async()=>{
  const client=supabase
  if(!client)return
  setLoading(true)
  try{
   const r=await client.rpc('hrb_v07_inventory')
   if(r.error)throw r.error
   if(!r.data||!Array.isArray(r.data.tanks)||!Array.isArray(r.data.movements)||!Array.isArray(r.data.opnames))
    throw new Error('Respons inventaris tidak lengkap')
   setRecords(r.data as Inventory)
  }catch(e){
   const isMissing=e&&typeof e==='object'&&'code' in e&&e.code==='PGRST202'
   setError(isMissing?'SQL HRB_FUEL_v0.7_inventory.sql belum terpasang pada Supabase.':errText(e))
  }finally{setLoading(false)}
 },[])
 useEffect(()=>{void load()},[load])
 const resetToken=()=>{pendingId.current=null;setError('');setSuccess('')}
 const resetForm=()=>{setTank('');setDestination('');setLiters('');setReference('');setNote('');setPhysical('');setReason('');resetToken()}
 const switchTab=(value:Tab)=>{setTab(value);resetForm()}
 const accessible=records.tanks.filter(x=>(x.site_name+' '+x.station_name+' '+x.tank_code+' '+x.tank_name).toLowerCase().includes(search.toLowerCase()))
 const postable=records.tanks.filter(x=>x.initialized&&x.can_post)
 const proposable=records.tanks.filter(x=>x.initialized&&x.can_propose)
 const source=records.tanks.find(x=>x.id===tank)
 const target=records.tanks.find(x=>x.id===destination)
 const eligibleDestinations=records.tanks.filter(x=>x.initialized&&x.can_post&&x.id!==tank&&x.site_id===source?.site_id)
 const lowCount=records.tanks.filter(x=>x.initialized&&Number(x.available_liters)<=Number(x.minimum_stock_liters)).length
 const anomaly=records.tanks.filter(x=>x.initialized&&Math.abs(Number(x.reconciliation_diff))>0.009).length
 const allStock=records.tanks.reduce((sum,t)=>sum+Number(t.available_liters||0),0)
 const canReceive=!!source?.initialized&&!!source.can_post&&literValid(liters)&&
   Number(liters)+Number(source.available_liters)<=Number(source.capacity_liters)&&reference.trim().length>=3&&reference.trim().length<=120&&note.trim().length<=500
 const canTransfer=!!source?.initialized&&!!source.can_post&&!!target&&literValid(liters)&&
    Number(liters)<=Number(source.available_liters)&&Number(liters)+Number(target.available_liters)<=Number(target.capacity_liters)&&
    source.site_id===target.site_id&&reference.trim().length>=3&&reference.trim().length<=120&&note.trim().length<=500
 const canPropose=!!source?.can_propose&&source.initialized&&opnameValid(physical)&&Number(physical)<=Number(source.capacity_liters)&&
   reason.trim().length>=5&&reason.trim().length<=500&&
   !records.opnames.some(o=>o.tank_id===tank&&o.status==='PENDING')

 async function save(e:FormEvent){
  e.preventDefault()
  const client=supabase
  if(!client||saving||!['receive','transfer','opname'].includes(tab))return
  const valid=tab==='receive'?canReceive:tab==='transfer'?canTransfer:canPropose
  if(!valid){setError('Periksa isian, otorisasi, stok tersedia, kapasitas tangki, dan status opname.');return}
  const confirmation=tab==='receive'
   ?'Konfirmasi penerimaan '+num(Number(liters))+' L ke '+source?.tank_name+'? Saldo tangki akan bertambah dan tercatat permanen.'
   :tab==='transfer'
    ?'Konfirmasi transfer '+num(Number(liters))+' L dari '+source?.tank_name+' ke '+target?.tank_name+'? Saldo kedua tangki akan berubah.'
    :'Ajukan hasil hitung fisik '+num(Number(physical))+' L untuk '+source?.tank_name+' kepada Kepala Logistik? Saldo tidak akan berubah sampai disetujui.'
  if(!window.confirm(confirmation))return
  if(!pendingId.current)pendingId.current=crypto.randomUUID()
  const id=pendingId.current
  setSaving(true);setError('');setSuccess('')
  try{
   const result=tab==='receive'
    ?await client.rpc('hrb_v07_receive',{p_id:id,p_tank:tank,p_liters:Number(liters),p_reference:reference.trim(),p_note:note.trim()})
    :tab==='transfer'
    ?await client.rpc('hrb_v07_transfer',{p_id:id,p_source:tank,p_destination:destination,p_liters:Number(liters),p_reference:reference.trim(),p_note:note.trim()})
    :await client.rpc('hrb_v07_opname_propose',{p_id:id,p_tank:tank,p_physical:Number(physical),p_reason:reason.trim()})
   if(result.error)throw result.error
   if(result.data!==id)throw new Error('Server belum mengonfirmasi ID transaksi')
   const message=tab==='opname'?'Usulan stock opname terkirim. Saldo belum berubah dan menunggu persetujuan Kepala Logistik.':'Mutasi stok berhasil dicatat secara atomik di database.'
   resetForm();setTab('overview');setSuccess(message)
   await load()
  }catch(e){
   setError('Hasil transaksi belum dapat dipastikan: '+errText(e)+'. Periksa histori terlebih dahulu sebelum mengulang. ID transaksi dipertahankan untuk mencegah duplikasi jika Anda mengirim ulang dengan data yang sama.')
   await load()
  }finally{setSaving(false)}
 }
 async function saveFrequency(e:FormEvent){
  e.preventDefault()
  if(saving||!canOpenStockOpening||!tank||!Number.isInteger(Number(frequency))||Number(frequency)<1||Number(frequency)>365)return
  if(!window.confirm('Tetapkan frekuensi stock opname '+frequency+' hari untuk '+source?.tank_name+'? Setiap perubahan akan dicatat dalam audit.'))return
  setSaving(true);setError('');setSuccess('')
  try{
   if(!supabase)throw new Error('Koneksi Supabase tidak tersedia')
   const result=await supabase.rpc('hrb_v07_set_opname_interval',{p_tank:tank,p_days:Number(frequency)})
   if(result.error)throw result.error
   if(result.data!==true)throw new Error('Jadwal belum dikonfirmasi database')
   setSuccess('Frekuensi stock opname disimpan dan dicatat dalam audit.')
   await load()
  }catch(e){setError('Gagal memperbarui frekuensi: '+errText(e))}
  finally{setSaving(false)}
 }
 async function decide(o:Opname,approve:boolean){
  if(saving||!o.can_decide)return
  const note=(decisionNotes[o.id]||'').trim()
  if(!approve&&note.length<5){setError('Penolakan wajib disertai alasan minimal 5 karakter.');return}
  if(!window.confirm(approve
    ?'Setujui stock opname '+o.tank_name+' dari '+num(o.recorded_liters)+' L menjadi '+num(o.physical_liters)+' L? Penyesuaian stok akan dicatat permanen.'
    :'Tolak stock opname '+o.tank_name+'? Saldo tidak akan berubah.'))return
  setSaving(true);setError('');setSuccess('')
  try{
   const client=supabase
   if(!client)throw new Error('Koneksi Supabase tidak tersedia')
   const result=await client.rpc('hrb_v07_opname_decide',{p_id:o.id,p_approve:approve,p_note:note})
   if(result.error)throw result.error
   if(result.data!==true)throw new Error('Keputusan belum dikonfirmasi server')
   setSuccess(approve?'Stock opname disetujui dan selisih stok telah direkonsiliasi.':'Stock opname ditolak tanpa mengubah saldo.')
   await load()
  }catch(e){
   setError('Keputusan belum dapat dipastikan: '+errText(e)+'. Periksa status opname sebelum mencoba kembali.')
   await load()
  }finally{setSaving(false)}
 }
 const selectTank=(allowed:Tank[],title:string,value:string,change:(x:string)=>void)=><label>{title}
  <select value={value} required onChange={e=>change(e.target.value)}>
    <option value="">Pilih tangki</option>
    {allowed.map(t=><option value={t.id} key={t.id}>
      {t.site_name} / {t.station_name} / {t.tank_name} ({t.tank_code}) — {num(t.available_liters)} L
    </option>)}
  </select>
 </label>
 return <div className="page-content">
  <div className="page-title"><div>
    <div className="eyebrow">FUEL INVENTORY · V0.7</div>
    <h1>Manajemen Stok Solar</h1>
    <p>Penerimaan, transfer tangki, stock opname dengan persetujuan, dan rekonsiliasi saldo seluruh site.</p>
  </div><button className="btn outline" disabled={loading||saving} onClick={()=>void load()}><RefreshCw size={16}/> Muat Ulang</button></div>
  <div className="info-note"><Database size={18}/><p>Saldo hanya berubah melalui transaksi berwenang. Kepala Logistik dan Admin Logistik Site dapat melakukan reversal penerimaan/transfer lewat Dashboard Mutasi Lengkap dengan alasan dan audit. Pengisian kendaraan, saldo awal dan opname tidak dapat direversal di sini.</p></div>
  {error&&<div className="error" role="alert"><AlertCircle size={17}/>{error}</div>}
  {success&&<div className="notice-banner" role="status"><CheckCircle2 size={17}/>{success}</div>}
  <div className="grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,210px),1fr))',gap:12,margin:'20px 0'}}>
   {[
    ['Tangki aktif',String(records.tanks.length)],
    ['Total stok tercatat',num(allStock)+' L'],
    ['Di bawah minimum',String(lowCount)],
    ['Selisih rekonsiliasi',String(anomaly)]
   ].map(([label,value])=><div key={label} className="panel" style={{margin:0,padding:17}}><div className="approval-caption">{label}</div><strong style={{fontSize:23}}>{value}</strong></div>)}
  </div>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',margin:'16px 0'}}>
   {([
    ['ledger','Dashboard Mutasi Lengkap'],
    ['overview','Saldo & Rekonsiliasi'], 
    ['receive','Penerimaan Solar'],
    ['transfer','Transfer Tangki'],
    ['opname','Stock Opname'],
    ...(canOpenStockOpening?[['rules','Jadwal Opname'] as const]:[])
   ] as const).map(([id,label])=><button type="button" className={'btn '+(tab===id?'primary':'outline')} key={id} onClick={()=>switchTab(id)}>{label}</button>)}
  </div>
  {loading&&<p role="status" className="approval-caption">Memuat data inventaris dari database...</p>}
  {tab==='ledger'&&<StockLedgerDashboard/>}
  {tab==='overview'&&<>
   <section className="panel">
    <div style={{display:'flex',gap:12,justifyContent:'space-between',flexWrap:'wrap',alignItems:'center'}}>
     <h3>Saldo Tangki dan Rekonsiliasi</h3>
     {canOpenStockOpening&&<button type="button" className="btn outline" onClick={onOpenStockOpening}>Saldo Awal Tangki</button>}
    </div>
    <input aria-label="Cari site, stasiun atau tangki" style={{margin:'12px 0',width:'min(420px,100%)'}} placeholder="Cari site, stasiun, atau kode tangki..." value={search} onChange={e=>setSearch(e.target.value)}/>
    <div className="table-scroll"><table className="data-table"><thead><tr>
      <th>Site / Stasiun</th><th>Tangki</th><th>Kapasitas</th><th>Saldo</th><th>Minimum</th><th>Jadwal Opname</th><th>Selisih Ledger</th><th>Status</th>
    </tr></thead><tbody>
    {accessible.map(t=><tr key={t.id}><td>{t.site_name}<div className="approval-caption">{t.station_name}</div></td>
     <td><strong>{t.tank_name}</strong><div className="approval-caption">{t.tank_code}</div></td>
     <td>{num(t.capacity_liters)} L</td><td>{t.initialized?num(t.available_liters)+' L':'—'}</td>
     <td>{num(t.minimum_stock_liters)} L</td>
     <td>{t.opname_interval_days?t.opname_interval_days+' hari':'Belum ditetapkan'}
       {t.next_opname_due&&<div className="approval-caption">Jatuh tempo: {dt(t.next_opname_due)}</div>}
     </td>
     <td>{t.initialized?num(t.reconciliation_diff)+' L':'—'}</td>
     <td>{!t.initialized?'Belum ada saldo awal':Math.abs(Number(t.reconciliation_diff))>0.009?'Perlu investigasi':Number(t.available_liters)<=Number(t.minimum_stock_liters)?'Stok minimum':'Normal'}</td>
    </tr>)}
    </tbody></table></div>
    {!accessible.length&&!loading&&<p className="approval-caption">Belum ada tangki yang tersedia untuk hak akses ini.</p>}
   </section>
   <section className="panel" style={{marginTop:18}}>
    <h3>Histori Inventaris v0.7</h3><p className="approval-caption">Hanya penerimaan, transfer, dan opname. Untuk pengisian kendaraan serta seluruh ledger, gunakan Dashboard Mutasi Lengkap.</p>
    <div className="table-scroll"><table className="data-table"><thead><tr><th>Waktu</th><th>Jenis</th><th>Dokumen</th><th>Tangki</th><th>Liter</th><th>Petugas</th></tr></thead><tbody>
     {records.movements.map(m=><tr key={m.id}><td>{dt(m.occurred_at)}</td><td>{m.kind}</td><td>{m.reference_no}<div className="approval-caption">{m.note}</div></td>
       <td>{m.source_tank_name?m.source_tank_name+' → ':''}{m.destination_tank_name}</td><td>{num(m.liters)} L</td><td>{m.actor_name}</td></tr>)}
    </tbody></table></div>
    {!records.movements.length&&<p className="approval-caption">Belum ada mutasi penerimaan, transfer, atau opname.</p>}
   </section>
  </>}
  {(tab==='receive'||tab==='transfer'||tab==='opname')&&<form className="panel approval-form" onSubmit={e=>void save(e)}>
   <h3>{tab==='receive'?'Catat Penerimaan Solar':tab==='transfer'?'Transfer Antar Tangki':'Usulkan Stock Opname'}</h3>
   <p className="approval-caption">{tab==='receive'
    ?'Pastikan liter nyata dari dokumen delivery order, satu referensi tidak boleh dipakai dua kali pada tangki yang sama.'
    :tab==='transfer'
    ?'Transfer hanya boleh antar tangki dalam site sama. Pengurangan dan penambahan stok terjadi dalam satu transaksi.'
    :'Admin Logistik Site memasukkan hasil pemeriksaan fisik. Hanya Kepala Logistik yang boleh menyetujui perubahan saldo.'}</p>
   <div className="approval-fields">
    {selectTank(tab==='opname'?proposable:postable,tab==='transfer'?'Tangki Asal *':'Tangki *',tank,v=>{setTank(v);setDestination('');resetToken()})}
    {tab==='transfer'&&selectTank(eligibleDestinations,'Tangki Tujuan *',destination,v=>{setDestination(v);resetToken()})}
    {tab==='opname'?<label>Stok Fisik Terukur (Liter) *
     <input type="number" min="0" step="0.01" value={physical} onChange={e=>{setPhysical(e.target.value);resetToken()}} required/>
    </label>:<label>Jumlah Liter *
     <input type="number" min="0.01" step="0.01" value={liters} onChange={e=>{setLiters(e.target.value);resetToken()}} required/>
    </label>}
    {tab!=='opname'&&<label>Nomor Dokumen / Referensi *
     <input maxLength={120} value={reference} placeholder={tab==='receive'?'Nomor DO / Surat Jalan':'Nomor dokumen transfer'} onChange={e=>{setReference(e.target.value);resetToken()}} required/>
    </label>}
    {tab==='opname'?<label>Alasan atau Bukti Hitung Fisik *
     <input maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);resetToken()}} required/>
    </label>:<label>Catatan
     <input maxLength={500} value={note} onChange={e=>{setNote(e.target.value);resetToken()}}/>
    </label>}
   </div>
   {tab==='opname'&&source&&<p className="approval-caption">
     Stok tercatat: <strong>{num(source.available_liters)} L</strong> · Selisih usulan: <strong>{physical!==''&&opnameValid(physical)?num(Number(physical)-Number(source.available_liters))+' L':'—'}</strong>
   </p>}
   <button className="btn primary" disabled={saving||loading||!(tab==='receive'?canReceive:tab==='transfer'?canTransfer:canPropose)}>
    {tab==='receive'?<Truck size={17}/>:tab==='transfer'?<ArrowLeftRight size={17}/>:<ClipboardCheck size={17}/>}
    {saving?'Memproses...':tab==='opname'?'Ajukan Stock Opname':'Simpan Mutasi Stok'}
   </button>
   {tab==='opname'&&!proposable.length&&<p className="approval-caption">Hanya Admin Logistik Site aktif dengan tangki yang telah memiliki saldo awal dapat mengajukan opname.</p>}
  </form>}
  {tab==='rules'&&canOpenStockOpening&&<form className="panel approval-form" onSubmit={e=>void saveFrequency(e)}>
    <h3>Penetapan Frekuensi Stock Opname</h3>
    <p className="approval-caption">Kepala Logistik mengatur interval dalam hari per tangki. Perubahan tercatat dalam audit dan tidak otomatis mengubah saldo.</p>
    <div className="approval-fields">
     {selectTank(records.tanks,'Tangki *',tank,v=>{setTank(v);resetToken()})}
     <label>Interval Stock Opname (hari) *
      <input required type="number" min="1" max="365" step="1" value={frequency} onChange={e=>setFrequency(e.target.value)}/>
     </label>
    </div>
    {source&&<p className="approval-caption">Frekuensi saat ini: {source.opname_interval_days||'Belum diatur'} hari. {source.next_opname_due&&'Jatuh tempo: '+dt(source.next_opname_due)}</p>}
    <button className="btn primary" disabled={!tank||saving||loading||!Number.isInteger(Number(frequency))||Number(frequency)<1||Number(frequency)>365}>Simpan Jadwal</button>
   </form>}
  {tab==='opname'&&<section className="panel" style={{marginTop:18}}>
   <h3>Daftar Persetujuan Stock Opname</h3>
   <div className="table-scroll"><table className="data-table"><thead><tr><th>Site / Tangki</th><th>Hasil Fisik</th><th>Saldo Sistem</th><th>Pengusul</th><th>Status</th><th>Keputusan</th></tr></thead><tbody>
    {records.opnames.map(o=><tr key={o.id}>
     <td>{o.station_name} / {o.tank_name}<div className="approval-caption">{dt(o.proposed_at)}</div></td>
     <td>{num(o.physical_liters)} L</td><td>{num(o.recorded_liters)} L</td>
     <td>{o.proposed_by_name}<div className="approval-caption">{o.reason}</div></td>
     <td>{o.status}{o.decided_at&&<div className="approval-caption">{dt(o.decided_at)}</div>}</td>
     <td>{o.can_decide?<div style={{minWidth:185,display:'grid',gap:6}}>
      <input aria-label={'Catatan keputusan '+o.tank_name} maxLength={500} placeholder="Catatan keputusan (wajib jika ditolak)"
       value={decisionNotes[o.id]||''} onChange={e=>setDecisionNotes(d=>({...d,[o.id]:e.target.value}))}/>
      <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
       <button type="button" className="btn primary" disabled={saving} onClick={()=>void decide(o,true)}>Setujui</button>
       <button type="button" className="btn outline" disabled={saving} onClick={()=>void decide(o,false)}>Tolak</button>
      </div>
     </div>:o.decision_note||'—'}</td>
    </tr>)}
   </tbody></table></div>
   {!records.opnames.length&&<p className="approval-caption">Belum ada pengajuan stock opname.</p>}
  </section>}
 </div>
}
