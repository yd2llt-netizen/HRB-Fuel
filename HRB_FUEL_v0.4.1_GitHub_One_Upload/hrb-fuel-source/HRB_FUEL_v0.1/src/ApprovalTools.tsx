import { useEffect, useState, type FormEvent } from 'react'
import { RefreshCw, ShieldCheck, Upload } from 'lucide-react'
import { functionError } from './repairTools'
import { supabase, textValue, type DataMap } from './lib'

export const signatureRoles=['DEPARTMENT_APPROVER','SITE_LOGISTICS_ADMIN','HEAD_LOGISTICS']
type Signature={id:string;png_base64:string;created_at:string}
type Assignment={site_id:string;department_id:string;approver_id:string;is_active:boolean;updated_at:string}
type Candidate={id:string;profile:{full_name:string;employee_code:string|null;is_active:boolean}|null;roles:{role_code:string;is_active:boolean}[]}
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
  return <div className="page-content"><div className="page-title"><div><div className="eyebrow">APPROVAL WORKSPACE</div><h1>Tanda Tangan Saya</h1><p>Kelola gambar tanda tangan pribadi untuk persetujuan voucher.</p></div><button className="btn outline" disabled={busy||reading} onClick={()=>void reload()}><RefreshCw size={16}/> Muat ulang</button></div>
    {error&&<div className="error">{error}</div>}{notice&&<div className="notice-banner" role="status">{notice}</div>}
    <div className="approval-grid"><div className="panel"><h3>Tanda tangan tersimpan</h3><p className="approval-caption">{current?new Date(current.created_at).toLocaleString('id-ID'):'Belum ada tanda tangan.'}</p><div className="signature-preview">{current?<img src={`data:image/png;base64,${current.png_base64}`} alt="Tanda tangan pribadi tersimpan"/>:<span>Belum diunggah</span>}</div><p className="approval-caption">Versi lama tidak ditimpa. Gambar bukan tanda tangan elektronik tersertifikasi.</p></div>
    <form className="panel approval-form" onSubmit={save}><h3>Unggah versi baru</h3><label className="approval-upload"><Upload size={22}/><span>Pilih foto PNG/JPG (maks. 5 MB)</span><input type="file" accept="image/png,image/jpeg" disabled={busy||reading} onChange={e=>{void choose(e.target.files?.[0]);e.target.value=''}}/></label>{reading&&<p>Memproses gambar...</p>}{draft&&<div className="signature-preview"><img src={`data:image/png;base64,${draft}`} alt="Pratinjau tanda tangan baru"/></div>}<label className="approval-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> Saya mengunggah tanda tangan milik saya dan mengizinkan penggunaannya hanya saat saya memberikan persetujuan.</label><button className="btn primary" disabled={!draft||!consent||busy||reading}>{busy?'Memproses...':'Simpan versi tanda tangan'}</button></form></div>
    <div className="notice-banner"><ShieldCheck size={18}/> Gambar hanya dapat dibaca pemilik akun melalui aplikasi. Penempelan pada voucher belum aktif pada v0.4.</div></div>
}
export function ApprovalAssignmentPage({data}:{data:DataMap}){
  const [rows,setRows]=useState<Assignment[]>([]);const [people,setPeople]=useState<Candidate[]>([])
  const [site,setSite]=useState('');const [dept,setDept]=useState('');const [person,setPerson]=useState('')
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [notice,setNotice]=useState('');const [loaded,setLoaded]=useState(false)
  async function reload(){const client=supabase;if(!client)return;setBusy(true);setError('');setLoaded(false);try{
    const mappings:Assignment[]=[]
    for(let i=0;;i+=500){const res=await client.from('hrb_approval_assignments').select('site_id,department_id,approver_id,is_active,updated_at').order('site_id').order('department_id').range(i,i+499);if(res.error)throw res.error;const batch=res.data as Assignment[];mappings.push(...batch);if(batch.length<500)break}
    const all:Candidate[]=[]
    for(let page=1;page<=200;page++){const res=await client.functions.invoke('hrb-user-admin',{body:{action:'list',page}});if(res.error)throw new Error(await functionError(res.error));const result=res.data as {users?:Candidate[];hasMore?:boolean;error?:string};if(result.error||!Array.isArray(result.users))throw new Error(result.error||'Respons akun tidak valid');all.push(...result.users);if(!result.hasMore)break;if(page===200)throw new Error('Daftar akun terlalu besar untuk dimuat lengkap.')}
    setRows(mappings);setPeople(all);setLoaded(true)
  }catch(e){setError(msg(e))}finally{setBusy(false)}}
  useEffect(()=>{void reload()},[])
  const candidates=people.filter(p=>p.profile?.is_active&&p.roles.some(r=>r.is_active&&r.role_code==='DEPARTMENT_APPROVER'))
  const activeSites=data.sites.filter(s=>s.is_active===true)
  const activeDepts=data.departments.filter(d=>d.is_active===true&&data.site_departments.some(r=>r.is_active===true&&r.site_id===site&&r.department_id===d.id))
  const name=(list:DataMap['sites'],id:string)=>textValue(list.find(s=>s.id===id)||{},'name')||id
  async function save(e:FormEvent){e.preventDefault();const client=supabase;if(!client||busy||!loaded||!site||!dept||!person)return;const existing=rows.find(r=>r.site_id===site&&r.department_id===dept);if(existing&&!window.confirm('Ganti atau aktifkan kembali penetapan atasan ini?'))return;setBusy(true);setError('');setNotice('');try{const query=existing?client.from('hrb_approval_assignments').update({approver_id:person,is_active:true}).eq('site_id',site).eq('department_id',dept):client.from('hrb_approval_assignments').insert({site_id:site,department_id:dept,approver_id:person,is_active:true});const res=await query.select('site_id').single();if(res.error)throw res.error;setNotice('Penetapan atasan berhasil disimpan.');setPerson('');await reload()}catch(e){setError(msg(e))}finally{setBusy(false)}}
  async function disable(row:Assignment){const client=supabase;if(!client||busy||!loaded||!window.confirm('Nonaktifkan pemetaan ini? Pengajuan baru tidak boleh diteruskan sampai atasan aktif ditetapkan.'))return;setBusy(true);setError('');setNotice('');try{const res=await client.from('hrb_approval_assignments').update({is_active:false}).eq('site_id',row.site_id).eq('department_id',row.department_id).select('site_id').single();if(res.error)throw res.error;setNotice('Pemetaan dinonaktifkan.');await reload()}catch(e){setError(msg(e))}finally{setBusy(false)}}
  return <div className="page-content"><div className="page-title"><div><div className="eyebrow">APPROVAL CONTROL</div><h1>Pemetaan Atasan Departemen</h1><p>Persetujuan mengikuti site asal dan departemen pemilik unit, bukan site pengisian.</p></div><button className="btn outline" disabled={busy} onClick={()=>void reload()}><RefreshCw size={16}/> Muat ulang</button></div>
  {error&&<div className="error">{error}</div>}{notice&&<div className="notice-banner" role="status">{notice}</div>}
  <form onSubmit={save} className="panel approval-form"><h3>Penetapan atasan</h3><div className="approval-fields"><label>Site asal<select required value={site} onChange={e=>{setSite(e.target.value);setDept('')}}><option value="">Pilih site</option>{activeSites.map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</select></label><label>Departemen pemilik<select required value={dept} onChange={e=>setDept(e.target.value)}><option value="">Pilih departemen</option>{activeDepts.map(d=><option key={String(d.id)} value={String(d.id)}>{String(d.name)}</option>)}</select></label><label>Atasan departemen<select required value={person} onChange={e=>setPerson(e.target.value)}><option value="">Pilih atasan</option>{candidates.map(p=><option key={p.id} value={p.id}>{p.profile?.full_name} {p.profile?.employee_code?`(${p.profile.employee_code})`:''}</option>)}</select></label></div><p className="approval-caption">Hanya relasi Site & Dept aktif dan akun DEPARTMENT_APPROVER aktif yang dapat dipilih. Satu atasan utama per pasangan site–departemen.</p><button className="btn primary" disabled={busy||!loaded||!site||!dept||!person}>Simpan penetapan</button></form>
  <div className="panel"><h3>Daftar pemetaan ({rows.length})</h3>{busy&&<p>Memuat data...</p>}<div className="approval-table"><table><thead><tr><th>Site</th><th>Departemen</th><th>Atasan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>{rows.map(r=><tr key={`${r.site_id}:${r.department_id}`}><td>{name(data.sites,r.site_id)}</td><td>{name(data.departments,r.department_id)}</td><td>{people.find(p=>p.id===r.approver_id)?.profile?.full_name||r.approver_id}</td><td>{!r.is_active?'Nonaktif':candidates.some(p=>p.id===r.approver_id)?'Aktif':'Perlu ditinjau'}</td><td><button className="btn outline" disabled={busy||!loaded||!r.is_active} onClick={()=>void disable(r)}>Nonaktifkan</button></td></tr>)}</tbody></table>{!rows.length&&!busy&&<p className="approval-caption">Belum ada pemetaan.</p>}</div></div></div>
}
