import { useEffect, useState, type FormEvent } from 'react'
import { RefreshCw, ShieldCheck, Upload } from 'lucide-react'
import { supabase } from './lib'

export const signatureRoles=['DEPARTMENT_APPROVER','SITE_LOGISTICS_ADMIN','HEAD_LOGISTICS']
type Signature={id:string;png_base64:string;created_at:string}
const msg=(e:unknown)=>e instanceof Error?e.message:typeof e==='object'&&e!==null&&'message' in e?String(e.message):String(e)

async function normalizeImage(file:File):Promise<string>{
  if(!['image/png','image/jpeg'].includes(file.type)||file.size>5*1024*1024)throw new Error('Gunakan PNG/JPG maksimal 5 MB.')
  const url=URL.createObjectURL(file)
  try {
    const image=new Image()
    image.src=url; await image.decode()
    if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>30000000)throw new Error('Dimensi gambar tidak valid atau terlalu besar.')
    const scale=Math.min(1,900/image.naturalWidth,350/image.naturalHeight)
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Browser tidak mendukung pengolahan gambar.')
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
    const png=canvas.toDataURL('image/png').split(',')[1]
    if(!png||png.length>350000)throw new Error('Gambar masih terlalu besar. Potong area tanda tangan dan gunakan latar sederhana.')
    return png
  }finally{URL.revokeObjectURL(url)}
}
export function SignaturePage({userId}:{userId:string}){
  const [current,setCurrent]=useState<Signature|null>(null)
  const [draft,setDraft]=useState('');const [consent,setConsent]=useState(false)
  const [busy,setBusy]=useState(false);const [reading,setReading]=useState(false);const [error,setError]=useState('');const [notice,setNotice]=useState('')
  async function reload(){const client=supabase;if(!client)return;setBusy(true);setError('');try{const {data,error}=await client.from('hrb_signature_versions').select('id,png_base64,created_at').eq('user_id',userId).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1).maybeSingle();if(error)throw error;setCurrent(data as Signature|null)}catch(e){setError(msg(e))}finally{setBusy(false)}}
  useEffect(()=>{void reload()},[userId])
  async function choose(file:File|undefined){setDraft('');setConsent(false);setError('');setNotice('');if(!file)return;setReading(true);try{setDraft(await normalizeImage(file))}catch(e){setError(msg(e))}finally{setReading(false)}}
  async function save(e:FormEvent){e.preventDefault();const client=supabase;if(!client||!draft||!consent||busy||reading)return;setBusy(true);setError('');setNotice('');try{const {data,error}=await client.from('hrb_signature_versions').insert({png_base64:draft}).select('id,png_base64,created_at').single();if(error)throw error;setCurrent(data as Signature);setDraft('');setConsent(false);setNotice('Versi tanda tangan baru tersimpan.')}catch(e){setError(msg(e))}finally{setBusy(false)}}
  return <div className="page-content"><div className="page-title"><div><div className="eyebrow">APPROVAL WORKSPACE</div><h1>Tanda Tangan Saya</h1><p>Dipakai saat Anda menyetujui voucher.</p></div><button className="btn outline" disabled={busy||reading} onClick={()=>void reload()}><RefreshCw size={16}/> Muat ulang</button></div>
    {error&&<div className="error">{error}</div>}{notice&&<div className="notice-banner" role="status">{notice}</div>}
    <div className="approval-grid"><div className="panel"><h3>Tanda tangan tersimpan</h3><p className="approval-caption">{current?new Date(current.created_at).toLocaleString('id-ID'):'Belum ada tanda tangan.'}</p><div className="signature-preview">{current?<img src={`data:image/png;base64,${current.png_base64}`} alt="Tanda tangan pribadi tersimpan"/>:<span>Belum diunggah</span>}</div><p className="approval-caption">Versi lama tetap tersimpan.</p></div>
    <form className="panel approval-form" onSubmit={save}><h3>Unggah versi baru</h3><label className="approval-upload"><Upload size={22}/><span>Pilih foto PNG/JPG (maks. 5 MB)</span><input type="file" accept="image/png,image/jpeg" disabled={busy||reading} onChange={e=>{void choose(e.target.files?.[0]);e.target.value=''}}/></label>{reading&&<p>Memproses gambar...</p>}{draft&&<div className="signature-preview"><img src={`data:image/png;base64,${draft}`} alt="Pratinjau tanda tangan baru"/></div>}<label className="approval-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> Ini tanda tangan saya dan hanya dipakai saat saya menyetujui.</label><button className="btn primary" disabled={!draft||!consent||busy||reading}>{busy?'Memproses...':'Simpan versi tanda tangan'}</button></form></div>
    <div className="notice-banner"><ShieldCheck size={18}/> Tanda tangan hanya bisa dilihat oleh Anda.</div></div>
}
