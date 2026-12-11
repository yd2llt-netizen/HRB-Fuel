import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Check, RefreshCw, Save } from 'lucide-react'
import { supabase } from './lib'
import './team.css'

type Row={
 site_id:string;site_name:string;site_code:string;format_text:string;reset_period:'NEVER'|'YEARLY'|'MONTHLY'
 start_seq:number;item_code:string;configured:boolean;last_seq:number|null;next_seq:number;next_no:string;issued:number
}
type Draft={format:string;reset:Row['reset_period'];start:string;item:string;next:string}
const errText=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):String(e)
const nice=(e:unknown)=>{
 const code=e&&typeof e==='object'&&'code' in e?String((e as {code:unknown}).code):''
 return code==='PGRST202'?'SQL HRB_FAST_v0.16 belum dipasang di Supabase. Hubungi Administrator.':errText(e)
}
/** Pratinjau lokal (WITA) dengan aturan yang sama seperti di server. */
function preview(format:string,site:string,seq:number){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Makassar',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
 const g=(t:string)=>parts.find(p=>p.type===t)?.value||''
 let o=format.replace(/\{SITE\}/g,site).replace(/\{YYYY\}/g,g('year')).replace(/\{YY\}/g,g('year').slice(2)).replace(/\{MM\}/g,g('month')).replace(/\{DD\}/g,g('day'))
 const m=o.match(/\{SEQ(?::([1-9]))?\}/)
 const n=m&&m[1]?Number(m[1]):1
 return o.replace(/\{SEQ(?::[1-9])?\}/,String(seq).padStart(n,'0'))
}
function formatProblem(f:string,reset:string){
 if(!f.trim())return 'Format wajib diisi'
 if(f.length>60)return 'Format maksimal 60 karakter'
 if((f.match(/\{SEQ/g)||[]).length!==1||!/\{SEQ(:[1-9])?\}/.test(f))return 'Format wajib memuat tepat satu {SEQ} atau {SEQ:6}'
 const rest=f.replace(/\{(SEQ(:[1-9])?|SITE|YYYY|YY|MM|DD)\}/g,'')
 if(/[{}]/.test(rest))return 'Ada kode dalam kurung { } yang tidak dikenali'
 if(!/^[A-Za-z0-9 /._-]*$/.test(rest))return 'Selain kode, hanya huruf, angka, spasi dan / . _ - yang boleh dipakai'
 if(reset==='YEARLY'&&!/\{(YYYY|YY)\}/.test(f))return 'Reset tahunan: format wajib memuat {YYYY} atau {YY}'
 if(reset==='MONTHLY'&&(!/\{(YYYY|YY)\}/.test(f)||!/\{MM\}/.test(f)))return 'Reset bulanan: format wajib memuat {YYYY}/{YY} dan {MM}'
 return ''
}

export function NumberingAdmin(){
 const [rows,setRows]=useState<Row[]>([]),[draft,setDraft]=useState<Record<string,Draft>>({})
 const [err,setErr]=useState(''),[ok,setOk]=useState(''),[loading,setLoading]=useState(false),[work,setWork]=useState('')
 const load=useCallback(async()=>{
  const c=supabase;if(!c)return
  setLoading(true)
  try{
   const r=await c.rpc('hrb_v16_numbering_get')
   if(r.error)throw r.error
   const list=(r.data||[]) as Row[]
   setRows(list)
   setDraft(Object.fromEntries(list.map(x=>[x.site_id,{format:x.format_text,reset:x.reset_period,start:String(x.start_seq),item:x.item_code,next:''}])))
   setErr('')
  }catch(e){setErr('Tidak dapat memuat penomoran: '+nice(e))}
  finally{setLoading(false)}
 },[])
 useEffect(()=>{void load()},[load])
 const patch=(id:string,k:keyof Draft,v:string)=>setDraft(d=>({...d,[id]:{...d[id],[k]:v}}))

 async function save(r:Row){
  const c=supabase,d=draft[r.site_id];if(!c||!d||work)return
  const bad=formatProblem(d.format,d.reset)
  if(bad){setErr(bad);return}
  const start=Number(d.start)
  if(!Number.isInteger(start)||start<1){setErr('Nomor awal harus bilangan bulat ≥ 1.');return}
  const nextRaw=d.next.trim()
  const next=nextRaw===''?null:Number(nextRaw)
  if(next!==null&&(!Number.isInteger(next)||next<1)){setErr('Nomor berikutnya harus bilangan bulat ≥ 1.');return}
  if(next!==null&&!window.confirm('Nomor voucher berikutnya untuk '+r.site_name+' akan diloncatkan ke '+preview(d.format,r.site_code,next)+'. Nomor tidak bisa dimundurkan. Lanjutkan?'))return
  setWork(r.site_id);setErr('');setOk('')
  try{
   const res=await c.rpc('hrb_v16_numbering_save',{p_site:r.site_id,p_format:d.format.trim(),p_reset:d.reset,p_start:start,p_item_code:d.item.trim(),p_next:next})
   if(res.error)throw res.error
   setOk('Pengaturan '+r.site_name+' disimpan. Voucher berikutnya: '+String((res.data as {next_no?:string})?.next_no||''))
   await load()
  }catch(e){setErr(nice(e))}
  finally{setWork('')}
 }

 return <div className="page-content vn">
  <div className="page-title"><div><h1>Penomoran Voucher</h1><p>Nomor voucher terbit otomatis saat pengajuan disetujui final, berurutan per site pengisian.</p></div>
   <button className="btn outline" onClick={()=>void load()} disabled={loading||Boolean(work)} aria-label="Muat ulang"><RefreshCw size={16} className={loading?'spin':''}/></button></div>
  {err&&<div className="error" role="alert"><AlertCircle size={16}/>{err}</div>}
  {ok&&<div className="notice-banner" role="status"><Check size={16}/>{ok}</div>}
  <div className="vn-help vn-card">
   <b>Kode yang bisa dipakai pada format</b>
   <span><code>{'{SEQ:6}'}</code> nomor urut 6 digit (wajib, boleh {'{SEQ:3}'}, {'{SEQ:4}'} dst.) · <code>{'{SITE}'}</code> kode site · <code>{'{YYYY}'}</code> tahun 4 digit · <code>{'{YY}'}</code> 2 digit · <code>{'{MM}'}</code> bulan · <code>{'{DD}'}</code> tanggal</span>
   <span>Contoh: <code>{'{SEQ:6}'}</code> → 005875 · <code>{'VCR/{SITE}/{YY}{MM}/{SEQ:4}'}</code> → VCR/KPO/2612/0012. Perubahan hanya berlaku untuk voucher berikutnya; nomor yang sudah terbit tidak berubah.</span>
  </div>
  {rows.map(r=>{
   const d=draft[r.site_id];if(!d)return null
   const bad=formatProblem(d.format,d.reset)
   const sampleSeq=d.next.trim()&&Number(d.next)>0?Number(d.next):r.next_seq
   return <section key={r.site_id} className="vn-card">
    <header><div><h3>{r.site_name} <small style={{fontWeight:600,color:'var(--u-mut)'}}>({r.site_code})</small></h3>
     <span>{r.configured?'Format diatur':'Memakai bawaan'} · {r.issued} voucher terbit</span></div></header>
    <div className="vn-next">Voucher berikutnya: <b>{r.next_no}</b>{r.last_seq!=null&&<span> · terakhir urutan {r.last_seq}</span>}</div>
    <div className="vn-grid">
     <label className="wide">Format nomor<input value={d.format} maxLength={60} onChange={e=>patch(r.site_id,'format',e.target.value)} spellCheck={false} autoCapitalize="off"/></label>
     <label>Reset urutan<select value={d.reset} onChange={e=>patch(r.site_id,'reset',e.target.value)}>
      <option value="NEVER">Tidak pernah (terus naik)</option><option value="YEARLY">Setiap tahun</option><option value="MONTHLY">Setiap bulan</option></select></label>
     <label>Nomor awal<input type="number" min={1} step={1} value={d.start} onChange={e=>patch(r.site_id,'start',e.target.value)}/></label>
     <label>Kode barang (Solar)<input value={d.item} maxLength={20} onChange={e=>patch(r.site_id,'item',e.target.value)}/></label>
     <label>Loncat ke nomor (opsional)<input type="number" min={1} step={1} placeholder={'mis. '+r.next_seq} value={d.next} onChange={e=>patch(r.site_id,'next',e.target.value)}/></label>
    </div>
    <div className="vn-prev">{bad?<span style={{color:'#b3382c'}}>{bad}</span>:<>Contoh hasil: <b>{preview(d.format,r.site_code,sampleSeq)}</b></>}</div>
    <p className="vn-help">“Loncat ke nomor” dipakai agar nomor melanjutkan buku voucher kertas yang sedang berjalan (mis. isi 5875 bila nomor kertas terakhir 5874). Hanya bisa maju.</p>
    <div className="vn-act"><button className="btn primary" disabled={Boolean(work)||Boolean(bad)} onClick={()=>void save(r)}><Save size={16}/>{work===r.site_id?'Menyimpan…':'Simpan'}</button></div>
   </section>})}
  {!rows.length&&!loading&&!err&&<p className="rq-empty">Belum ada site aktif.</p>}
 </div>
}
