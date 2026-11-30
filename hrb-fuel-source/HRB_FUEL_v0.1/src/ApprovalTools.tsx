import { useEffect, useState, type FormEvent } from 'react'
import { RefreshCw, ShieldCheck, Upload } from 'lucide-react'
import { supabase, textValue, type DataMap } from './lib'

export const signatureRoles=['DEPARTMENT_APPROVER','SITE_LOGISTICS_ADMIN','HEAD_LOGISTICS']
type Signature={id:string;png_base64:string;created_at:string}
type Assignment={site_id:string;approver_id:string;is_active:boolean;updated_at:string}
type Candidate={id:string;profile:{full_name:string;employee_code:string|null;is_active:boolean;site_id:string|null;archived_at?:string|null}|null;roles:{role_code:string;is_active:boolean;site_id?:string|null}[]}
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
  const [rows,setRows]=useState<Assignment[]>([])
  const [people,setPeople]=useState<Candidate[]>([])
  const [site,setSite]=useState(''),[person,setPerson]=useState('')
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loaded,setLoaded]=useState(false)

  async function reload(){
    const client=supabase;if(!client)return
    setBusy(true);setError('');setLoaded(false)
    try{
      const {data:allMappings,error:mapError}=await client.rpc('hrb_site_approval_list')
      if(mapError){
        if(mapError.code==='PGRST202')throw new Error('SQL Pemetaan Atasan Site belum terpasang. Jalankan SQL HRB_FUEL_site_approver_v051.sql di Supabase.')
        throw mapError
      }
      if(!Array.isArray(allMappings))throw new Error('Respons daftar pemetaan site tidak valid')
      const all:Candidate[]=[]
      for(let page=1;page<=200;page++){
        const res=await client.functions.invoke('hrb-user-admin',{body:{action:'list',page}})
        if(res.error)throw res.error
        const result=res.data as {users?:Candidate[];hasMore?:boolean;error?:string}
        if(result.error||!Array.isArray(result.users))throw new Error(result.error||'Respons akun tidak valid')
        all.push(...result.users)
        if(!result.hasMore)break
        if(page===200)throw new Error('Daftar akun terlalu besar untuk dimuat lengkap.')
      }
      setRows(allMappings as Assignment[]);setPeople(all);setLoaded(true)
    }catch(e){setError(msg(e))}finally{setBusy(false)}
  }
  useEffect(()=>{void reload()},[])

  const activeSites=data.sites.filter(s=>s.is_active===true)
  const candidates=people.filter(p=>p.profile?.is_active&&p.profile.site_id===site&&p.roles.some(r=>r.is_active&&r.role_code==='DEPARTMENT_APPROVER'))
  const readiness=activeSites.map(s=>{
    const siteId=String(s.id)
    const mapping=rows.find(r=>r.site_id===siteId)
    const target=people.find(p=>p.id===mapping?.approver_id)
    const validApprover=Boolean(mapping?.is_active&&target?.profile?.is_active&&target.profile.site_id===siteId&&
      target.roles.some(r=>r.is_active&&r.role_code==='DEPARTMENT_APPROVER'))
    const candidates=people.filter(p=>p.profile?.is_active&&p.profile.site_id===siteId&&
      p.roles.some(r=>r.is_active&&r.role_code==='DEPARTMENT_APPROVER'))
    const siteAdmin=people.some(p=>p.profile?.is_active&&
      p.roles.some(r=>r.is_active&&r.role_code==='SITE_LOGISTICS_ADMIN'&&r.site_id===siteId))
    const head=people.some(p=>p.profile?.is_active&&p.roles.some(r=>r.is_active&&r.role_code==='HEAD_LOGISTICS'))
    const stations=data.fuel_stations.filter(st=>st.is_active&&st.site_id===siteId).length
    const detail=stations===0?'Belum ada stasiun aktif':
      !mapping?.is_active?'Atasan Site belum dipetakan':
      !validApprover?'Atasan dipetakan, tetapi akun/role/site perlu diperiksa':
      !siteAdmin?'Admin Logistik Site belum aktif':
      !head?'Kepala Logistik belum aktif':'Kandidat approval tersedia'
    return {siteId,label:String(s.name),stations,validApprover,candidates:candidates.length,siteAdmin,head,detail,ready:stations>0&&validApprover&&siteAdmin&&head}
  })
  const name=(list:DataMap['sites'],id:string)=>textValue(list.find(s=>s.id===id)||{},'name')||id
  async function save(e:FormEvent){
    e.preventDefault();const client=supabase
    if(!client||busy||!loaded||!site||!person||!candidates.some(c=>c.id===person))return
    const existing=rows.find(r=>r.site_id===site)
    if(existing&&!window.confirm('Perbarui atasan untuk site ini? Pengajuan tahap pertama akan dialihkan kepada atasan yang baru.'))return
    setBusy(true);setError('');setNotice('')
    try{
      const {data:ok,error:saveError}=await client.rpc('hrb_site_approval_set',{p_site:site,p_approver:person})
      if(saveError)throw saveError
      if(ok!==true)throw new Error('Penyimpanan pemetaan belum dikonfirmasi.')
      setNotice('Atasan untuk site pengisian berhasil disimpan. Seluruh departemen di site tersebut memakai pemetaan ini.')
      setPerson('');await reload()
    }catch(e){setError(msg(e))}finally{setBusy(false)}
  }
  async function disable(row:Assignment){
    const client=supabase
    if(!client||busy||!loaded||!row.is_active||!window.confirm('Nonaktifkan atasan untuk site ini? Pengajuan baru yang mengisi di site ini tidak dapat diproses sampai atasan baru ditetapkan.'))return
    setBusy(true);setError('');setNotice('')
    try{
      const {data:ok,error:disableError}=await client.rpc('hrb_site_approval_disable',{p_site:row.site_id})
      if(disableError)throw disableError
      if(ok!==true)throw new Error('Penonaktifan pemetaan belum dikonfirmasi.')
      setNotice('Pemetaan atasan site berhasil dinonaktifkan.');await reload()
    }catch(e){setError(msg(e))}finally{setBusy(false)}
  }
  return <div className="page-content">
    <div className="page-title"><div><div className="eyebrow">APPROVAL CONTROL</div><h1>Pemetaan Atasan Site</h1><p>Satu atasan utama per site pengisian BBM. Berlaku untuk seluruh departemen dan semua stasiun BBM yang berada di site tersebut.</p></div><button className="btn outline" disabled={busy} onClick={()=>void reload()}><RefreshCw size={16}/> Muat ulang</button></div>
    {error&&<div className="error" role="alert">{error}</div>}{notice&&<div className="notice-banner" role="status">{notice}</div>}
    <div className="info-note"><ShieldCheck size={18}/><p>Pemetaan lama per departemen tidak digunakan untuk pengajuan baru. Pilih satu Atasan Site bagi tiap site pengisian. Tampilan kesiapan di bawah adalah pemeriksaan awal; validasi final tetap dilakukan di database saat Operator mengirim pengajuan.</p></div>
    <div className="panel" style={{marginBottom:18}}>
      <h3>Kesiapan Pengajuan per Site</h3>
      <p className="approval-caption">Cek pemetaan Atasan Site, Admin Logistik Site, Kepala Logistik dan stasiun aktif sebelum Operator mengajukan BBM.</p>
      <div className="approval-table"><table><thead><tr><th>Site pengisian</th><th>Stasiun</th><th>Atasan</th><th>Admin Site</th><th>Kepala Logistik</th><th>Status / Aksi</th></tr></thead><tbody>
      {readiness.map(r=><tr key={r.siteId}>
        <td>{r.label}</td>
        <td>{r.stations} aktif</td>
        <td>{r.validApprover?'Terpetakan':r.candidates?'Belum terpetakan ('+r.candidates+' kandidat)':'Belum ada kandidat'}</td>
        <td>{r.siteAdmin?'Ada':'Belum ada'}</td>
        <td>{r.head?'Ada':'Belum ada'}</td>
        <td><span style={{fontSize:12,color:r.ready?'#0d7a6c':'#ad6428'}}>{loaded?r.detail:'Memuat...'}</span>{!r.validApprover&&
          <button type="button" className="small-action" style={{marginLeft:8}} onClick={()=>{setSite(r.siteId);setPerson('')}}>Atur</button>}</td>
      </tr>)}
      </tbody></table></div>
      <p className="approval-caption">Jika semua indikator tampak siap tetapi pengajuan tetap gagal, jalankan pemeriksaan SQL stasiun (lihat HRB_FUEL_v051_diagnosis_pengajuan.sql) untuk memastikan status arsip dan kesesuaian ID site.</p>
    </div>
    <form onSubmit={save} className="panel approval-form"><h3>Atasan per lokasi site pengisian</h3>
      <div className="approval-fields">
        <label>Site pengisian BBM<select required value={site} onChange={e=>{setSite(e.target.value);setPerson('')}}><option value="">Pilih site pengisian</option>{activeSites.map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</select></label>
        <label>Atasan Site<select required value={person} onChange={e=>setPerson(e.target.value)}><option value="">Pilih atasan untuk site ini</option>{candidates.map(p=><option key={p.id} value={p.id}>{p.profile?.full_name} {p.profile?.employee_code?`(${p.profile.employee_code})`:''}</option>)}</select></label>
      </div>
      <p className="approval-caption">Daftar atasan hanya menampilkan akun aktif dengan role Atasan Departemen yang Site Karyawannya cocok dengan lokasi pengisian yang dipilih. Tidak perlu memilih departemen.</p>
      <button className="btn primary" disabled={busy||!loaded||!site||!person}>Simpan Atasan Site</button>
    </form>
    <div className="panel"><h3>Daftar Atasan per Site ({rows.length})</h3>
      {busy&&<p>Memuat data...</p>}
      <div className="approval-table"><table><thead><tr><th>Site pengisian</th><th>Atasan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
        {rows.map(r=><tr key={r.site_id}><td>{name(data.sites,r.site_id)}</td><td>{people.find(p=>p.id===r.approver_id)?.profile?.full_name||r.approver_id}</td><td>{!r.is_active?'Nonaktif':people.some(p=>p.id===r.approver_id&&p.profile?.is_active&&p.profile.site_id===r.site_id&&p.roles.some(x=>x.is_active&&x.role_code==='DEPARTMENT_APPROVER'))?'Aktif':'Perlu ditinjau'}</td><td><button className="btn outline" disabled={busy||!loaded||!r.is_active} onClick={()=>void disable(r)}>Nonaktifkan</button></td></tr>)}
      </tbody></table>{!rows.length&&!busy&&<p className="approval-caption">Belum ada pemetaan atasan per site.</p>}</div>
    </div>
  </div>
}
