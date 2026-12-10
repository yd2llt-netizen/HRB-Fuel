import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ArrowDownToLine, Download, FileUp, RefreshCw, Search, X } from 'lucide-react'
import { supabase } from './lib'
import {
 buildBbmWorkbook, buildTemplate, downloadWorkbook, parseBbmFile,
 type BbmRow, type ParsedImport
} from './bbmExcel'

type Tank={id:string;tank_code:string;tank_name:string;site_id:string;site_name:string;available_liters:number|null;minimum_stock_liters:number;initialized:boolean}
type Mv={
 ledger_id:number;occurred_at:string;action:string;delta_liters:number;balance_after:number;request_id:string|null
 tank_id:string;tank_code:string;tank_name:string;unit_label:string|null;registration_plate:string|null
 driver_name:string|null;recorded_by:string;description:string;reference_no:string|null
}
type Report={tanks:Tank[];transactions:Mv[]}

const MONTHS=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
const fmt=(n:number|null|undefined)=>Number(n??0).toLocaleString('id-ID',{maximumFractionDigits:1})
const wita=(s:string)=>{
 const d=new Date(new Date(s).getTime()+8*3600*1000)
 return d.toISOString().slice(0,10)
}
const errText=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):String(e)

function tipeOf(a:string,delta:number):BbmRow['tipe']{
 if(a==='OPENING')return 'SALDO_AWAL'
 if(['RECEIPT','TRANSFER_IN'].includes(a))return 'MASUK'
 if(['FILL','TRANSFER_OUT','RECEIPT_REVERSAL'].includes(a))return 'KELUAR'
 return delta>=0?'MASUK':'KELUAR'
}
function toRow(m:Mv,seq:number):BbmRow{
 const tipe=tipeOf(m.action,m.delta_liters)
 const v=Math.abs(Number(m.delta_liters))
 const day=wita(m.occurred_at)
 return {
  tanggal:day,tangki:m.tank_code,tipe,departemen:'',user:m.driver_name||'',kategori:'',
  unit:m.unit_label||'',noPolisi:m.registration_plate||'',noRegister:'',hmkmAwal:null,hmkmAkhir:null,satuan:'',
  noPo:'',noGrIr:'',noVoucher:m.request_id?m.request_id.slice(0,8).toUpperCase():'',
  masuk:tipe==='KELUAR'?null:v,keluar:tipe==='KELUAR'?v:null,keterangan:m.description||m.reference_no||'',
  status:'OK',id:`${m.tank_code}-${day.slice(0,4)}-${String(seq).padStart(5,'0')}`,inputOleh:m.recorded_by||''
 }
}

export function TankMonitor({canImport}:{canImport:boolean}){
 const now=new Date()
 const [year,setYear]=useState(now.getFullYear())
 const [month,setMonth]=useState(0)
 const [tankId,setTankId]=useState('')
 const [q,setQ]=useState('')
 const [report,setReport]=useState<Report|null>(null)
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const [imp,setImp]=useState<{parsed:ParsedImport[];tank:string}|null>(null)
 const [impMsg,setImpMsg]=useState('')
 const file=useRef<HTMLInputElement>(null)

 const load=useCallback(async()=>{
  const client=supabase;if(!client)return
  setLoading(true);setError('')
  try{
   const r=await client.rpc('hrb_v073_stock_report',{
    p_site:null,p_tank:tankId||null,p_from:`${year}-01-01`,p_to:`${year}-12-31`,p_action:null,p_offset:0,p_limit:1000
   })
   if(r.error)throw r.error
   const d=r.data as Partial<Report>|null
   if(!d||!Array.isArray(d.tanks)||!Array.isArray(d.transactions))throw new Error('Respons laporan tidak lengkap')
   setReport({tanks:d.tanks as Tank[],transactions:d.transactions as Mv[]})
  }catch(e){setError(errText(e))}
  finally{setLoading(false)}
 },[year,tankId])
 useEffect(()=>{void load()},[load])

 const tanks=report?.tanks??[]
 const rows=useMemo(()=>{
  const list=[...(report?.transactions??[])].sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)||a.ledger_id-b.ledger_id)
  return list.map((m,i)=>({m,r:toRow(m,i+1)}))
 },[report])
 const inMonth=useMemo(()=>rows.filter(x=>!month||Number(x.r.tanggal.slice(5,7))===month),[rows,month])
 const shown=useMemo(()=>{
  const s=q.trim().toLowerCase()
  return s?inMonth.filter(x=>[x.r.unit,x.r.noPolisi,x.r.user,x.r.keterangan,x.r.tangki,x.r.noVoucher].join(' ').toLowerCase().includes(s)):inMonth
 },[inMonth,q])
 const kpi=useMemo(()=>{
  let masuk=0,keluar=0,saldoAwal=0
  for(const x of inMonth){
   if(x.r.tipe==='SALDO_AWAL')saldoAwal+=x.r.masuk||0
   else{masuk+=x.r.masuk||0;keluar+=x.r.keluar||0}
  }
  return {masuk,keluar,saldoAwal,n:inMonth.length}
 },[inMonth])
 const bars=useMemo(()=>{
  const a=Array(12).fill(0)
  for(const x of rows)if(x.r.tipe==='KELUAR')a[Number(x.r.tanggal.slice(5,7))-1]+=x.r.keluar||0
  return a as number[]
 },[rows])
 const maxBar=Math.max(1,...bars)
 const perTank=useMemo(()=>{
  const map=new Map<string,{in:number;out:number}>()
  for(const x of inMonth){
   const t=map.get(x.m.tank_id)||{in:0,out:0}
   if(x.r.tipe!=='KELUAR')t.in+=x.r.masuk||0;else t.out+=x.r.keluar||0
   map.set(x.m.tank_id,t)
  }
  return map
 },[inMonth])

 async function exportXlsx(){
  setBusy(true)
  try{
   const by:Record<string,BbmRow[]>={}
   for(const x of rows)(by[x.r.tangki]??=[]).push(x.r)
   for(const t of tanks)by[t.tank_code]??=[]
   const wb=await buildBbmWorkbook(by,year)
   await downloadWorkbook(wb,`BBM_${year}${tankId?'_'+(tanks.find(t=>t.id===tankId)?.tank_code||''):''}.xlsx`)
  }catch(e){setError(errText(e))}finally{setBusy(false)}
 }
 async function downloadTemplate(){
  setBusy(true)
  try{await downloadWorkbook(await buildTemplate(),'Template_Import_BBM.xlsx')}
  catch(e){setError(errText(e))}finally{setBusy(false)}
 }
 async function pickFile(f:File|undefined){
  if(!f)return
  setBusy(true);setImpMsg('');setError('')
  try{
   const parsed=await parseBbmFile(f)
   if(!parsed.length)throw new Error('Format tidak dikenali. Gunakan template dari tombol Template.')
   setImp({parsed,tank:tankId||tanks[0]?.id||''})
  }catch(e){setError(errText(e))}finally{setBusy(false);if(file.current)file.current.value=''}
 }
 async function commitImport(){
  const client=supabase;if(!client||!imp)return
  const good=imp.parsed.flatMap(p=>p.rows)
  if(!imp.tank||!good.length)return
  if(!window.confirm(`Simpan ${good.length} baris riwayat ke tangki terpilih? Data impor ditandai IMPOR dan tidak mengubah saldo tangki.`))return
  setBusy(true);setError('')
  try{
   const r=await client.rpc('hrb_v10_import_bbm',{p_tank:imp.tank,p_rows:good})
   if(r.error){
    if(r.error.code==='PGRST202')throw new Error('SQL HRB_FAST_v0.10_import_riwayat.sql belum dipasang di Supabase.')
    throw r.error
   }
   setImpMsg(`${good.length} baris riwayat tersimpan.`);setImp(null)
  }catch(e){setError(errText(e))}finally{setBusy(false)}
 }

 const years=[now.getFullYear(),now.getFullYear()-1,now.getFullYear()-2]
 return <div className="page-content tm">
  <div className="page-title"><div><h1>Monitoring Tangki</h1></div>
   <div className="tm-actions">
    <button className="btn outline" onClick={()=>void load()} disabled={loading} aria-label="Muat ulang"><RefreshCw size={16} className={loading?'spin':''}/></button>
    {canImport&&<>
     <button className="btn outline" title="Unduh template impor" aria-label="Unduh template impor" onClick={()=>void downloadTemplate()} disabled={busy}><ArrowDownToLine size={16}/><span>Template</span></button>
     <button className="btn outline" title="Impor riwayat dari Excel" aria-label="Impor riwayat dari Excel" onClick={()=>file.current?.click()} disabled={busy}><FileUp size={16}/><span>Impor</span></button>
     <input ref={file} type="file" accept=".xlsx" hidden onChange={e=>void pickFile(e.target.files?.[0])}/>
    </>}
    <button className="btn primary" onClick={()=>void exportXlsx()} disabled={busy||!rows.length}><Download size={16}/><span>Ekspor</span></button>
   </div>
  </div>

  <div className="tm-filter">
   <select value={tankId} onChange={e=>setTankId(e.target.value)} aria-label="Tangki"><option value="">Semua tangki</option>{tanks.map(t=><option key={t.id} value={t.id}>{t.tank_name}</option>)}</select>
   <select value={year} onChange={e=>setYear(Number(e.target.value))} aria-label="Tahun">{years.map(y=><option key={y}>{y}</option>)}</select>
   <select value={month} onChange={e=>setMonth(Number(e.target.value))} aria-label="Bulan"><option value={0}>Setahun</option>{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select>
  </div>

  {error&&<div className="error"><AlertCircle size={16}/>{error}</div>}
  {impMsg&&<div className="notice-banner" role="status">{impMsg}</div>}
  {report&&report.transactions.length>=1000&&<div className="info-note"><AlertCircle size={16}/><p>Data dipotong 1.000 baris. Persempit dengan memilih tangki.</p></div>}

  <div className="tm-tanks">
   {tanks.filter(t=>!tankId||t.id===tankId).map(t=>{
    const cap=t.available_liters??0
    const low=t.initialized&&cap<=t.minimum_stock_liters
    const p=perTank.get(t.id)
    return <button key={t.id} type="button" className={'tm-tank'+(low?' low':'')} onClick={()=>setTankId(id=>id===t.id?'':t.id)}>
     <span className="tm-tank-name">{t.tank_name}</span>
     <b>{t.initialized?fmt(t.available_liters):'—'}<small> L</small></b>
     <span className="tm-gauge"><i style={{width:`${t.initialized&&t.minimum_stock_liters>0?Math.min(100,cap/Math.max(cap,t.minimum_stock_liters*4)*100):0}%`}}/></span>
     <span className="tm-tank-io"><em>↓ {fmt(p?.in)}</em><em>↑ {fmt(p?.out)}</em></span>
     {low&&<span className="tm-low">Di bawah minimum</span>}
    </button>
   })}
  </div>

  <div className="tm-kpi">
   <div><small>Saldo awal</small><b>{fmt(kpi.saldoAwal)}</b></div>
   <div><small>Masuk</small><b>{fmt(kpi.masuk)}</b></div>
   <div><small>Keluar</small><b>{fmt(kpi.keluar)}</b></div>
   <div><small>Transaksi</small><b>{fmt(kpi.n)}</b></div>
  </div>

  <div className="panel tm-chart">
   <div className="tm-bars">{bars.map((v,i)=><button key={i} type="button" className={month===i+1?'on':''} onClick={()=>setMonth(m=>m===i+1?0:i+1)} aria-label={`${MONTHS[i]} ${fmt(v)} liter`}>
    <i style={{height:`${v/maxBar*100}%`}}/><span>{MONTHS[i]}</span></button>)}</div>
  </div>

  <div className="panel master-panel">
   <div className="master-toolbar"><div className="search-field"><Search size={17}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Cari unit, nopol, nama"/></div><span className="results-count">{shown.length} baris</span></div>
   <div className="table-scroll"><table className="data-table tm-table"><thead><tr><th>Tanggal</th><th>Tangki</th><th>Tipe</th><th>Unit</th><th>Pengguna</th><th>Voucher</th><th className="right">Masuk</th><th className="right">Keluar</th><th className="right">Saldo</th></tr></thead>
    <tbody>{[...shown].reverse().slice(0,300).map(({m,r})=><tr key={m.ledger_id}>
     <td data-l="Tanggal">{r.tanggal}</td><td data-l="Tangki">{r.tangki}</td>
     <td data-l="Tipe"><span className={'tm-tag '+r.tipe}>{r.tipe==='SALDO_AWAL'?'Saldo awal':r.tipe==='MASUK'?'Masuk':'Keluar'}</span></td>
     <td data-l="Unit" className="primary-cell">{r.unit||'—'}{r.noPolisi&&<small> {r.noPolisi}</small>}</td>
     <td data-l="Pengguna">{r.user||'—'}</td><td data-l="Voucher">{r.noVoucher||'—'}</td>
     <td data-l="Masuk" className="right">{r.masuk?fmt(r.masuk):''}</td><td data-l="Keluar" className="right">{r.keluar?fmt(r.keluar):''}</td>
     <td data-l="Saldo" className="right">{fmt(m.balance_after)}</td></tr>)}</tbody></table></div>
   {!shown.length&&<div className="empty"><strong>{loading?'Memuat…':'Belum ada transaksi'}</strong></div>}
  </div>

  {imp&&<div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-label="Impor riwayat">
   <div className="modal-header"><h2>Impor riwayat BBM</h2><button className="icon-button" onClick={()=>setImp(null)} aria-label="Tutup"><X size={18}/></button></div>
   <div className="modal-body">
    <label className="form-field"><span>Simpan ke tangki</span>
     <select value={imp.tank} onChange={e=>setImp(s=>s&&({...s,tank:e.target.value}))}>{tanks.map(t=><option key={t.id} value={t.id}>{t.tank_name}</option>)}</select></label>
    {imp.parsed.map(p=><div key={p.sheet} className="tm-imp">
     <b>{p.sheet}</b><span>{p.rows.length} baris siap</span>
     {p.errors.length>0&&<details><summary>{p.errors.length} baris ditolak</summary><ul>{p.errors.slice(0,30).map(e=><li key={e}>{e}</li>)}</ul></details>}
    </div>)}
    <div className="info-note"><AlertCircle size={16}/><p>Riwayat impor tidak mengubah saldo tangki berjalan.</p></div>
   </div>
   <div className="modal-footer"><button className="btn outline" onClick={()=>setImp(null)}>Batal</button>
    <button className="btn primary" disabled={busy||!imp.parsed.some(p=>p.rows.length)} onClick={()=>void commitImport()}>Simpan</button></div>
  </div></div>}
 </div>
}
