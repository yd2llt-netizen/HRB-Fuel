import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, ArrowDownToLine, Download, FileUp, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react'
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
type Level={id:string;code:string;name:string;station_name:string;site_id:string;site_name:string;capacity:number;minimum:number;level:number;source:'LEDGER'|'IMPOR'|'KOSONG';last_date:string|null;daily:{d:string;keluar:number;masuk:number}[]}
type Hist={id:number;tank_id:string;tanggal:string;tipe:BbmRow['tipe'];departemen:string|null;user_nama:string|null;kategori:string|null;unit:string|null;no_polisi:string|null;no_register:string|null;hm_km_awal:number|null;hm_km_akhir:number|null;satuan:string|null;no_po:string|null;no_gr_ir:string|null;no_voucher:string|null;liter_masuk:number|null;liter_keluar:number|null;keterangan:string|null;status_data:string|null;src_id:string|null}
type Line={key:string;r:BbmRow;saldo:number|null;src:'APP'|'IMPOR';tankId:string}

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

function Jar({t,onClick,on}:{t:Level;onClick:()=>void;on:boolean}){
 const [fill,setFill]=useState(0)
 const pct=t.capacity>0?Math.max(0,Math.min(100,t.level/t.capacity*100)):0
 useEffect(()=>{const id=window.setTimeout(()=>setFill(pct),80);return()=>window.clearTimeout(id)},[pct])
 const minPct=t.capacity>0?Math.min(100,t.minimum/t.capacity*100):0
 const tone=t.source==='KOSONG'?'empty':pct<=Math.max(minPct,15)?'low':pct<45?'mid':'ok'
 const wave=<svg className="jw" viewBox="0 0 240 12" preserveAspectRatio="none" aria-hidden="true"><path d="M0 6 Q30 0 60 6 T120 6 T180 6 T240 6 V12 H0Z"/></svg>
 return <button type="button" className={'jar '+tone+(on?' sel':'')} onClick={onClick} aria-label={`${t.name} ${Math.round(pct)} persen`}>
  <div className="jar-glass">
   <div className="jar-liquid" style={{height:`${fill}%`}}>
    <div className="jw-wrap w1">{wave}</div><div className="jw-wrap w2">{wave}</div>
    <i className="bub b1"/><i className="bub b2"/><i className="bub b3"/>
   </div>
   {minPct>0&&<span className="jar-min" style={{bottom:`${minPct}%`}}/>}
   <span className="jar-tick" style={{bottom:'25%'}}/><span className="jar-tick" style={{bottom:'50%'}}/><span className="jar-tick" style={{bottom:'75%'}}/>
   <span className="jar-gloss"/>
   <span className="jar-pct">{t.source==='KOSONG'?'—':Math.round(pct)}<small>{t.source==='KOSONG'?'':'%'}</small></span>
  </div>
  <div className="jar-info">
   <b>{t.name}</b><span className="jar-site">{t.site_name}</span>
   <span className="jar-l">{t.source==='KOSONG'?'Belum ada saldo':`${fmt(t.level)} / ${fmt(t.capacity)} L`}</span>
  </div>
 </button>
}

function Trend({days}:{days:{d:string;keluar:number;masuk:number}[]}){
 const W=600,H=170,PL=34,PR=8,PT=12,PB=22
 const max=Math.max(10,...days.flatMap(x=>[x.keluar,x.masuk]))
 const nice=Math.ceil(max/4/10)*10*4||40
 const X=(i:number)=>PL+i*(W-PL-PR)/Math.max(1,days.length-1)
 const Y=(v:number)=>PT+(H-PT-PB)*(1-v/nice)
 const path=(k:'keluar'|'masuk')=>days.map((x,i)=>`${i?'L':'M'}${X(i).toFixed(1)} ${Y(x[k]).toFixed(1)}`).join(' ')
 const area=`${path('keluar')} L${X(days.length-1)} ${H-PB} L${X(0)} ${H-PB}Z`
 const [hover,setHover]=useState<number|null>(null)
 return <div className="trend">
  <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Grafik 14 hari" onMouseLeave={()=>setHover(null)}>
   <defs><linearGradient id="trg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#2563eb" stopOpacity=".28"/><stop offset="1" stopColor="#2563eb" stopOpacity="0"/></linearGradient></defs>
   {[0,1,2,3,4].map(i=>{const v=nice*i/4;return <g key={i}><line x1={PL} x2={W-PR} y1={Y(v)} y2={Y(v)} className="tg"/><text x={PL-5} y={Y(v)+3.5} className="ta" textAnchor="end">{v>=1000?`${(v/1000).toFixed(v%1000?1:0)}k`:v}</text></g>})}
   <path d={area} fill="url(#trg)"/>
   <path d={path('masuk')} className="tl in"/>
   <path d={path('keluar')} className="tl out"/>
   {days.map((x,i)=><g key={x.d} onMouseEnter={()=>setHover(i)} onClick={()=>setHover(i)}>
    <rect x={X(i)-((W-PL-PR)/days.length)/2} y={PT} width={(W-PL-PR)/days.length} height={H-PT-PB} fill="transparent"/>
    {(i%2===0||i===days.length-1)&&<text x={X(i)} y={H-6} className="ta" textAnchor="middle">{x.d.slice(8)}</text>}
    {(hover===i||i===days.length-1)&&<circle cx={X(i)} cy={Y(x.keluar)} r="4.5" className="td"/>}
   </g>)}
   {hover!=null&&<g><line x1={X(hover)} x2={X(hover)} y1={PT} y2={H-PB} className="tg"/></g>}
  </svg>
  {hover!=null&&<div className="trend-tip"><b>{days[hover].d.slice(5).split('-').reverse().join('/')}</b> keluar {fmt(days[hover].keluar)} L · masuk {fmt(days[hover].masuk)} L</div>}
  <div className="trend-leg"><span className="out">Keluar</span><span className="in">Masuk</span></div>
 </div>
}

export function TankMonitor({canImport,onNavigate,canRegister,isSuper,top}:{canImport:boolean;onNavigate?:(p:string)=>void;canRegister?:boolean;isSuper?:boolean;top?:ReactNode}){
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
 const [levels,setLevels]=useState<Level[]>([])
 const [hist,setHist]=useState<Hist[]>([])
 const file=useRef<HTMLInputElement>(null)

 const load=useCallback(async()=>{
  const client=supabase;if(!client)return
  setLoading(true);setError('')
  try{
   // Server membatasi 1–100 baris per permintaan, jadi diambil bertahap (maks. 20 halaman = 2.000 baris).
   let tanksOut:Tank[]=[];const txOut:Mv[]=[]
   for(let page=0;page<20;page++){
    const r=await client.rpc('hrb_v073_stock_report',{
     p_site:null,p_tank:tankId||null,p_from:`${year}-01-01`,p_to:`${year}-12-31`,p_action:null,p_offset:page*100,p_limit:100
    })
    if(r.error)throw r.error
    const d=r.data as Partial<Report>|null
    if(!d||!Array.isArray(d.tanks)||!Array.isArray(d.transactions))throw new Error('Respons laporan tidak lengkap')
    if(!page)tanksOut=d.tanks as Tank[]
    txOut.push(...(d.transactions as Mv[]))
    if(d.transactions.length<100)break
   }
   setReport({tanks:tanksOut,transactions:txOut})
  }catch(e){setError(errText(e))}
  try{
   const lv=await client.rpc('hrb_v10_tank_levels')
   if(lv.error){
    if(lv.error.code==='PGRST202')throw new Error('SQL HRB_FAST_v0.11 belum dipasang di Supabase.')
    throw lv.error
   }
   const L=(lv.data as Level[])||[]
   setLevels(L)
   const ids=(tankId?L.filter(t=>t.id===tankId):L).map(t=>t.id)
   const hs=await Promise.all(ids.map(id=>client.rpc('hrb_v10_history',{p_tank:id,p_limit:2000})))
   setHist(hs.flatMap(h=>(h.data as Hist[])||[]).filter(h=>h.tanggal.startsWith(String(year))))
  }catch(e){setError(x=>x||errText(e))}
  finally{setLoading(false)}
 },[year,tankId])
 useEffect(()=>{void load()},[load])

 const tanks=report?.tanks??[]
 const code=useCallback((id:string)=>levels.find(t=>t.id===id)?.code||tanks.find(t=>t.id===id)?.tank_code||'',[levels,tanks])
 const rows=useMemo<Line[]>(()=>{
  const ledger=[...(report?.transactions??[])].sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)||a.ledger_id-b.ledger_id)
   .map((m,i):Line=>({key:'L'+m.ledger_id,r:toRow(m,i+1),saldo:Number(m.balance_after),src:'APP',tankId:m.tank_id}))
  const imported=hist.map((h):Line=>({key:'H'+h.id,saldo:null,src:'IMPOR',tankId:h.tank_id,r:{
   tanggal:h.tanggal,tangki:code(h.tank_id),tipe:h.tipe,departemen:h.departemen||'',user:h.user_nama||'',kategori:h.kategori||'',unit:h.unit||'',
   noPolisi:h.no_polisi||'',noRegister:h.no_register||'',hmkmAwal:h.hm_km_awal,hmkmAkhir:h.hm_km_akhir,satuan:h.satuan||'',noPo:h.no_po||'',
   noGrIr:h.no_gr_ir||'',noVoucher:h.no_voucher||'',masuk:h.liter_masuk,keluar:h.liter_keluar,keterangan:h.keterangan||'',status:h.status_data||'OK',
   id:h.src_id||`IMP-${h.id}`,inputOleh:'Impor'}}))
  return [...imported,...ledger].sort((a,b)=>a.r.tanggal.localeCompare(b.r.tanggal))
 },[report,hist,code])
 const inMonth=useMemo(()=>rows.filter(x=>!month||Number(x.r.tanggal.slice(5,7))===month),[rows,month])
 const shown=useMemo(()=>{
  const s=q.trim().toLowerCase()
  return s?inMonth.filter(x=>[x.r.unit,x.r.noPolisi,x.r.user,x.r.keterangan,x.r.tangki,x.r.noVoucher].join(' ').toLowerCase().includes(s)):inMonth
 },[inMonth,q])
 const vis=useMemo(()=>tankId?levels.filter(t=>t.id===tankId):levels,[levels,tankId])
 const kpi=useMemo(()=>{
  const total=vis.reduce((a,t)=>a+t.level,0),cap=vis.reduce((a,t)=>a+t.capacity,0)
  const days=vis.flatMap(t=>t.daily)
  return {total,cap,pct:cap?total/cap*100:0,keluar:days.reduce((a,d)=>a+d.keluar,0),masuk:days.reduce((a,d)=>a+d.masuk,0),
   low:vis.filter(t=>t.source!=='KOSONG'&&t.capacity>0&&t.level/t.capacity*100<=Math.max(15,t.minimum/t.capacity*100)).length}
 },[vis])
 const trend=useMemo(()=>{
  const m=new Map<string,{d:string;keluar:number;masuk:number}>()
  for(const t of vis)for(const d of t.daily){const x=m.get(d.d)||{d:d.d,keluar:0,masuk:0};x.keluar+=Number(d.keluar);x.masuk+=Number(d.masuk);m.set(d.d,x)}
  return [...m.values()].sort((a,b)=>a.d.localeCompare(b.d))
 },[vis])

 async function exportXlsx(){
  setBusy(true)
  try{
   const by:Record<string,BbmRow[]>={}
   for(const x of rows)(by[x.r.tangki]??=[]).push(x.r)
   for(const t of levels)by[t.code]??=[]
   const wb=await buildBbmWorkbook(by,year)
   await downloadWorkbook(wb,`BBM_${year}${tankId?'_'+code(tankId):''}.xlsx`)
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
   setImp({parsed,tank:tankId||levels[0]?.id||''})
  }catch(e){setError(errText(e))}finally{setBusy(false);if(file.current)file.current.value=''}
 }
 async function commitImport(){
  const client=supabase;if(!client||!imp)return
  const good=imp.parsed.flatMap(p=>p.rows)
  if(!imp.tank||!good.length)return
  if(!window.confirm(`Simpan ${good.length} baris riwayat ke tangki terpilih? Baris dengan ID yang sudah ada dilewati.`))return
  setBusy(true);setError('')
  try{
   const r=await client.rpc('hrb_v10_import_bbm',{p_tank:imp.tank,p_rows:good})
   if(r.error){
    if(r.error.code==='PGRST202')throw new Error('SQL HRB_FAST_v0.11 belum dipasang di Supabase.')
    throw r.error
   }
   setImpMsg(`${Number(r.data)} baris baru tersimpan${Number(r.data)<good.length?`, ${good.length-Number(r.data)} dilewati (sudah ada)`:''}.`);setImp(null)
   await load()
  }catch(e){setError(errText(e))}finally{setBusy(false)}
 }

 async function clearHist(){
  const client=supabase;if(!client||!imp?.tank)return
  if(!window.confirm('Hapus SEMUA riwayat impor tangki ini? Transaksi aplikasi tidak terpengaruh.'))return
  setBusy(true);setError('')
  try{const r=await client.rpc('hrb_v10_clear_history',{p_tank:imp.tank});if(r.error)throw r.error;setImpMsg(`${Number(r.data)} baris riwayat impor dihapus.`);await load()}
  catch(e){setError(errText(e))}finally{setBusy(false)}
 }

 const years=[now.getFullYear(),now.getFullYear()-1,now.getFullYear()-2]
 return <div className="page-content tm">
  {top}
  <div className="page-title"><div><h1>Stok Tangki</h1></div>
   <div className="tm-actions">
    <button className="btn outline" onClick={()=>void load()} disabled={loading} aria-label="Muat ulang"><RefreshCw size={16} className={loading?'spin':''}/></button>
    {canRegister&&onNavigate&&<button className="btn outline" onClick={()=>onNavigate('tank-station')}><Plus size={16}/><span>Tangki</span></button>}
    {canImport&&<>
     <button className="btn outline" aria-label="Unduh template impor" onClick={()=>void downloadTemplate()} disabled={busy}><ArrowDownToLine size={16}/><span>Template</span></button>
     <button className="btn outline" aria-label="Impor dari Excel" onClick={()=>file.current?.click()} disabled={busy||!levels.length}><FileUp size={16}/><span>Impor</span></button>
     <input ref={file} type="file" accept=".xlsx" hidden onChange={e=>void pickFile(e.target.files?.[0])}/>
    </>}
    <button className="btn primary" onClick={()=>void exportXlsx()} disabled={busy||!rows.length}><Download size={16}/><span>Ekspor</span></button>
   </div>
  </div>

  {error&&<div className="error"><AlertCircle size={16}/>{error}</div>}
  {impMsg&&<div className="notice-banner" role="status">{impMsg}</div>}

  <div className="tm-kpi">
   <div><small>Total stok</small><b>{fmt(kpi.total)} <em>L</em></b></div>
   <div><small>Terisi</small><b>{Math.round(kpi.pct)}<em>%</em></b></div>
   <div><small>Keluar 14 hari</small><b>{fmt(kpi.keluar)} <em>L</em></b></div>
   <div className={kpi.low?'bad':''}><small>Tangki kritis</small><b>{kpi.low}</b></div>
  </div>

  <div className="jars">
   {levels.map(t=><Jar key={t.id} t={t} on={tankId===t.id} onClick={()=>setTankId(id=>id===t.id?'':t.id)}/>)}
   {!levels.length&&!loading&&<div className="empty"><strong>Belum ada tangki</strong></div>}
  </div>

  <div className="panel tm-chart"><Trend days={trend}/></div>

  <div className="tm-filter">
   <select value={tankId} onChange={e=>setTankId(e.target.value)} aria-label="Tangki"><option value="">Semua tangki</option>{levels.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>
   <select value={year} onChange={e=>setYear(Number(e.target.value))} aria-label="Tahun">{years.map(y=><option key={y}>{y}</option>)}</select>
   <select value={month} onChange={e=>setMonth(Number(e.target.value))} aria-label="Bulan"><option value={0}>Setahun</option>{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select>
  </div>

  <div className="panel master-panel">
   <div className="master-toolbar"><div className="search-field"><Search size={17}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Cari unit, nopol, nama"/></div><span className="results-count">{shown.length} baris</span></div>
   <div className="table-scroll"><table className="data-table tm-table"><thead><tr><th>Tanggal</th><th>Tangki</th><th>Tipe</th><th>Unit</th><th>Pengguna</th><th>Voucher</th><th className="right">Masuk</th><th className="right">Keluar</th><th className="right">Saldo</th></tr></thead>
    <tbody>{[...shown].reverse().slice(0,300).map(({key,r,saldo,src})=><tr key={key}>
     <td data-l="Tanggal">{r.tanggal}</td><td data-l="Tangki">{r.tangki}</td>
     <td data-l="Tipe"><span className={'tm-tag '+r.tipe}>{r.tipe==='SALDO_AWAL'?'Saldo awal':r.tipe==='MASUK'?'Masuk':'Keluar'}</span>{src==='IMPOR'&&<span className="tm-imp-tag">Impor</span>}</td>
     <td data-l="Unit" className="primary-cell">{r.unit||'—'}{r.noPolisi&&<small> {r.noPolisi}</small>}</td>
     <td data-l="Pengguna">{r.user||'—'}</td><td data-l="Voucher">{r.noVoucher||'—'}</td>
     <td data-l="Masuk" className="right">{r.masuk?fmt(r.masuk):''}</td><td data-l="Keluar" className="right">{r.keluar?fmt(r.keluar):''}</td>
     <td data-l="Saldo" className="right">{saldo==null?'':fmt(saldo)}</td></tr>)}</tbody></table></div>
   {!shown.length&&<div className="empty"><strong>{loading?'Memuat…':'Belum ada transaksi'}</strong></div>}
  </div>

  {imp&&<div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-label="Impor riwayat">
   <div className="modal-header"><h2>Impor dari Excel</h2><button className="icon-button" onClick={()=>setImp(null)} aria-label="Tutup"><X size={18}/></button></div>
   <div className="modal-body">
    <label className="form-field"><span>Simpan ke tangki</span>
     <select value={imp.tank} onChange={e=>setImp(s=>s&&({...s,tank:e.target.value}))}>{levels.map(t=><option key={t.id} value={t.id}>{t.name} — {t.site_name}</option>)}</select></label>
    {imp.parsed.map(p=><div key={p.sheet} className="tm-imp">
     <b>{p.sheet}</b><span>{p.rows.length} baris siap</span>
     {p.errors.length>0&&<details><summary>{p.errors.length} baris ditolak</summary><ul>{p.errors.slice(0,30).map(e=><li key={e}>{e}</li>)}</ul></details>}
    </div>)}
    {isSuper&&<button type="button" className="btn outline tm-clear" disabled={busy} onClick={()=>void clearHist()}><Trash2 size={15}/>Kosongkan riwayat impor tangki ini</button>}
   </div>
   <div className="modal-footer"><button className="btn outline" onClick={()=>setImp(null)}>Batal</button>
    <button className="btn primary" disabled={busy||!imp.parsed.some(p=>p.rows.length)} onClick={()=>void commitImport()}>Simpan</button></div>
  </div></div>}
 </div>
}
