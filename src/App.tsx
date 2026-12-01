import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ApprovalAssignmentPage, SignaturePage, signatureRoles } from './ApprovalTools'
import { FuelRequestPage } from './FuelRequests'
import { FuelAttendantPage, FuelStockOpeningPage } from './FuelAttendant'
import { FuelInventoryPage } from './FuelInventory'
import { RoleHome, workspaceOrder, workspacePaths, mobileShortcutOrder } from './RoleWorkspace'
import { ImportDialog, QrDialog, GpsCapture } from './MasterTools'
import { NotaAdminPage, NotaBbmPage, readNotaUnlock, useSecretTap, writeNotaUnlock } from './NotaBbm'
import { FuelMobileHome } from './FuelMobileHome'
import { InstallButton } from './pwa'
import { importable } from './masterImport'
import type { User } from '@supabase/supabase-js'
import {
  Activity, AlertCircle, ArrowRight, ArrowUpRight, Bell, Building2, CarFront, Check,
  ChevronRight, CircleHelp, ClipboardList, Database, FileClock, Fuel,
  Gauge, Layers3, LockKeyhole, LogOut, Map as MapIcon, MapPin, Menu, Plus, Receipt, RefreshCw, Search,
  Settings2, ShieldCheck, SlidersHorizontal, Truck, Users, Warehouse, X
} from 'lucide-react'
import {
  canWrite, configured, descriptions, emptyData, names, roleLabels,
  safeColumns, shortNumber, supabase, tableKeys, textValue, type DataMap, type DataRow, type TableKey
} from './lib'

function readableError(error: unknown): string {
  if (error && typeof error === 'object') {
    const e = error as Record<string, unknown>
    const parts = [e.message, e.details, e.hint, typeof e.code === 'string' ? 'Kode: ' + e.code : null]
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    if (parts.length) return [...new Set(parts)].join(' | ')
  }
  return typeof error === 'string' ? error : 'Terjadi kesalahan. Periksa koneksi atau log server.'
}
async function accountApiError(error: unknown): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error && error.context instanceof Response) {
    const response = error.context
    try {
      const body: unknown = await response.clone().json()
      if (body && typeof body === 'object') {
        const e = body as Record<string, unknown>
        const detail = typeof e.error === 'string' ? e.error : readableError(e)
        return 'HTTP ' + response.status + ': ' + detail
      }
    } catch { /* fallback to status */ }
    return 'HTTP ' + response.status + ': ' + readableError(error)
  }
  return readableError(error)
}
type Field = {name: string; label: string; kind?: 'text'|'number'|'boolean'|'select'; required?: boolean; choices?: {value: string; label: string}[]; ref?: TableKey; locked?: boolean; hint?: string}
const fieldSets: Record<TableKey, Field[]> = {
  sites: [
    {name:'code', label:'Kode Site', required:true, locked:true},
    {name:'name', label:'Nama Site', required:true},
    {name:'is_active', label:'Status Aktif', kind:'boolean'}
  ],
  departments: [
    {name:'code',label:'Kode Departemen',required:true,locked:true},
    {name:'name',label:'Nama Departemen',required:true},
    {name:'is_active',label:'Status Aktif',kind:'boolean'}
  ],
  site_departments: [
    {name:'site_id',label:'Site',kind:'select',ref:'sites',required:true,locked:true},
    {name:'department_id',label:'Departemen',kind:'select',ref:'departments',required:true,locked:true},
    {name:'is_active',label:'Status Aktif',kind:'boolean'}
  ],
  fuel_stations: [
    {name:'site_id',label:'Site Pengisian',kind:'select',ref:'sites',required:true,locked:true},
    {name:'code',label:'Kode Stasiun',required:true,locked:true},
    {name:'name',label:'Nama Stasiun',required:true},
    {name:'description',label:'Keterangan'},
    {name:'latitude',label:'Latitude',kind:'number',hint:'Koordinat GPS; biarkan kosong jika belum tersedia'},
    {name:'longitude',label:'Longitude',kind:'number'},
    {name:'gps_radius_m',label:'Radius GPS (meter)',kind:'number'},
    {name:'is_active',label:'Status Aktif',kind:'boolean'}
  ],
  fuel_tanks: [
    {name:'station_id',label:'Stasiun BBM',kind:'select',ref:'fuel_stations',required:true,locked:true},
    {name:'code',label:'Kode Tangki',required:true,locked:true},
    {name:'name',label:'Nama Tangki',required:true},
    {name:'tank_type',label:'Jenis Tangki',kind:'select',required:true,choices:[{value:'MAIN',label:'Tangki Utama'},{value:'RESERVE',label:'Tangki Cadangan'}]},
    {name:'capacity_liters',label:'Kapasitas (Liter)',kind:'number',required:true},
    {name:'minimum_stock_liters',label:'Batas Minimum (Liter)',kind:'number',required:true},
    {name:'is_active',label:'Status Aktif',kind:'boolean'}
  ],
  units: [
    {name:'unit_code',label:'Kode Unit',required:true,locked:true},
    {name:'unit_type',label:'Jenis Unit',kind:'select',required:true,choices:[
      {value:'LV',label:'Kendaraan LV'}, {value:'HEAVY_EQUIPMENT',label:'Alat Berat'}, {value:'GENSET',label:'Genset'}, {value:'OTHER',label:'Mesin Lainnya'}]},
    {name:'unit_number',label:'Nomor Internal Unit'},
    {name:'registration_plate',label:'Nomor Polisi'},
    {name:'brand',label:'Merek'},
    {name:'model',label:'Model'},
    {name:'site_id',label:'Site Asal',kind:'select',ref:'sites',required:true},
    {name:'department_id',label:'Departemen Pemilik',kind:'select',ref:'departments',hint:'Wajib sebelum unit diaktifkan'},
    {name:'current_location',label:'Lokasi Unit'},
    {name:'meter_type',label:'Jenis Meter',kind:'select',required:true,choices:[{value:'KM',label:'Kilometer'},{value:'HM',label:'Hour Meter'},{value:'NONE',label:'Tidak Ada'}]},
    {name:'is_active',label:'Status Aktif',kind:'boolean'}
  ]
}
const listingColumns: Record<TableKey, string[]> = {
  sites:['code','name','is_active'], departments:['code','name','is_active'],
  site_departments:['site_id','department_id','is_active'],
  fuel_stations:['code','name','site_id','latitude','longitude','is_active'],
  fuel_tanks:['code','name','station_id','tank_type','capacity_liters','minimum_stock_liters','is_active'],
  units:['unit_code','registration_plate','unit_type','site_id','department_id','current_location','is_active']
}
const pretty = (key: string) => ({
  code:'Kode',name:'Nama',is_active:'Status',site_id:'Site',department_id:'Departemen',station_id:'Stasiun',
  latitude:'Latitude',longitude:'Longitude',tank_type:'Jenis',capacity_liters:'Kapasitas',minimum_stock_liters:'Minimum',
  unit_code:'Kode Unit',registration_plate:'Nomor Polisi',unit_type:'Jenis Unit',current_location:'Lokasi Unit'
} as Record<string,string>)[key] || key

function Brand({ light = false }: { light?: boolean }) {
  return <div className={'brand ' + (light ? 'brand-light' : '')}>
    <div className="brand-icon"><Fuel size={22} strokeWidth={2.35}/></div>
    <div><div className="brand-title">HRB <span>FUEL</span></div><div className="brand-subtitle">FUEL MANAGEMENT SYSTEM</div></div>
  </div>
}

function SetupScreen() {
  return <div className="setup-screen"><div className="setup-card">
    <Brand /><div className="setup-divider"/><div className="setup-icon"><Settings2 size={26}/></div>
    <h1>Hubungkan project Supabase</h1>
    <p>Aplikasi React sudah disiapkan. Agar login dan data Master HRB FUEL aktif, isi konfigurasi pada file <code>.env.local</code> di komputer Anda.</p>
    <div className="code-sample">VITE_SUPABASE_URL=https://PROJECT_REF.supabase.co<br/>VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...</div>
    <p className="hint">Gunakan <b>Publishable Key</b>, bukan <b>Secret / service_role key</b>. Key dapat ditemukan pada Project Settings → API Keys. Restart server setelah mengubah file.</p>
  </div></div>
}

type PasswordFlow = 'none' | 'invite' | 'recovery'
const passwordFlowFromUrl = (): PasswordFlow => {
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  if (query.get('auth') === 'recovery' || hash.get('type') === 'recovery') return 'recovery'
  if (query.get('auth') === 'invite' || hash.get('type') === 'invite') return 'invite'
  return 'none'
}
const emailLinkError = (): string => {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  if (hash.get('error_code') === 'otp_expired') return 'Tautan email sudah kedaluwarsa atau telah digunakan. Minta tautan baru melalui pemulihan password.'
  if (hash.has('error')) return 'Tautan autentikasi tidak dapat digunakan. Silakan minta tautan baru.'
  return ''
}

function PasswordSetup({ mode, onDone }: { mode: Exclude<PasswordFlow, 'none'>; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 10) { setError('Password minimal 10 karakter.'); return }
    if (password !== repeat) { setError('Konfirmasi password tidak sama.'); return }
    if (!supabase) { setError('Koneksi Supabase belum tersedia.'); return }
    setPending(true)
    const { error: authError } = await supabase.auth.updateUser({ password })
    setPending(false)
    if (authError) { setError(authError.message); return }
    window.history.replaceState({}, document.title, window.location.pathname)
    onDone()
  }
  return <div className="setup-screen"><div className="setup-card">
    <Brand/><div className="setup-divider"/><div className="setup-icon"><LockKeyhole size={26}/></div>
    <h1>{mode === 'invite' ? 'Aktivasi akun HRB FUEL' : 'Buat password baru'}</h1>
    <p>{mode === 'invite' ? 'Undangan berhasil diverifikasi. Tetapkan password pribadi untuk akun Anda.' : 'Tautan pemulihan berhasil diverifikasi. Masukkan password baru.'}</p>
    <form className="login-form" onSubmit={submit}>
      <label>Password Baru<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} required minLength={10} placeholder="Minimal 10 karakter"/></label>
      <label>Ulangi Password<input type="password" autoComplete="new-password" value={repeat} onChange={e=>setRepeat(e.target.value)} required minLength={10} placeholder="Ketik kembali password"/></label>
      {error && <div className="error"><AlertCircle size={16}/>{error}</div>}
      <button type="submit" className="btn primary login-submit" disabled={pending}>{pending?'Menyimpan...':'Simpan Password'}<ArrowRight size={17}/></button>
    </form>
    <p className="hint">Jangan berikan password kepada Administrator atau petugas lain.</p>
  </div></div>
}

function Login({ onLogin, onReset, initialMessage = '' }: { onLogin: (e: string, p: string) => Promise<string | null>; onReset: (email: string) => Promise<string | null>; initialMessage?: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(initialMessage)
  const [resetPending, setResetPending] = useState(false)
  const [info, setInfo] = useState('')
  async function resetPassword() {
    setError(''); setInfo('')
    if (!email.trim()) { setError('Isi email akun terlebih dahulu untuk meminta tautan pemulihan.'); return }
    setResetPending(true)
    const result = await onReset(email.trim())
    setResetPending(false)
    if (result) setError(result)
    else setInfo('Jika email terdaftar, tautan pemulihan password akan dikirim. Periksa Inbox dan Spam.')
  }
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(''); setPending(true)
    const result = await onLogin(email.trim(), password)
    if (result) setError(result)
    setPending(false)
  }
  return <div className="login-layout">
    <section className="login-side"><Brand light/><div className="login-side-content">
      <div className="eyebrow light">PT HUTAN RINDANG BANUA</div>
      <h1>Fuel operations,<br/><em>under control.</em></h1>
      <p>Satu sistem terintegrasi untuk identitas unit, stasiun, persediaan, dan pengendalian solar perusahaan.</p>
      <div className="side-line"/><div className="side-stat"><div><span>06</span><small>Lokasi Operasional</small></div><div><span>07</span><small>Jenis Pengguna</small></div><div><span>01</span><small>Pusat Kendali</small></div></div>
    </div><div className="login-foot">INTERNAL ENTERPRISE SYSTEM <span>•</span> DEVELOPMENT v0.6</div></section>
    <section className="login-main"><div className="login-card">
      <div className="login-lock"><LockKeyhole size={24}/></div>
      <div className="eyebrow">SECURE ACCESS</div><h2>Masuk ke HRB FUEL</h2>
      <p>Gunakan akun yang telah dibuat oleh Administrator melalui Supabase Authentication.</p>
      <form onSubmit={submit} className="login-form">
        <label>Email Perusahaan<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="nama@perusahaan.com"/></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="Masukkan password"/></label>
        {error && <div className="error"><AlertCircle size={16}/>{error}</div>}
        {info && <p className="hint" role="status">{info}</p>}
        <button type="button" className="inline-action" onClick={()=>void resetPassword()} disabled={resetPending}>{resetPending?'Mengirim...':'Lupa password / tautan undangan kedaluwarsa?'}</button>
        <button type="submit" className="btn primary login-submit" disabled={pending}>{pending?'Memverifikasi...':'Masuk ke Dashboard'}<ArrowRight size={17}/></button>
      </form>
      <div className="secure-note"><ShieldCheck size={17}/> Akses aplikasi dilindungi Authentication dan RLS Supabase.</div>
    </div></section>
  </div>
}

type SessionData = {user: User; profile: DataRow | null; roles: string[]}

function Dashboard({data,roles,onNavigate,error}: {data:DataMap;roles:string[];onNavigate:(key:string)=>void;error:string}) {
  const activeUnits = data.units.filter(u=>u.is_active).length
  const stats = [
    {label:'Site Operasional',v:data.sites.filter(r=>r.is_active).length,icon:Building2,shade:'teal',suffix:'site'},
    {label:'Unit Terdaftar',v:data.units.length,icon:CarFront,shade:'blue',suffix:'unit'},
    {label:'Stasiun BBM',v:data.fuel_stations.length,icon:Fuel,shade:'violet',suffix:'stasiun'},
    {label:'Tangki Tercatat',v:data.fuel_tanks.length,icon:Database,shade:'amber',suffix:'tangki'},
  ]
  const bySite = data.sites.map(s=>({
    name: textValue(s,'name').replace('Site ',''),
    units: data.units.filter(u=>u.site_id===s.id).length,
    stations: data.fuel_stations.filter(f=>f.site_id===s.id).length
  }))
  const maxUnits = Math.max(1,...bySite.map(d=>d.units))
  return <div className="page-content">
    <div className="page-title"><div><div className="eyebrow">OPERATIONAL OVERVIEW</div><h1>Dashboard Pusat</h1><p>Ringkasan data master berdasarkan database HRB FUEL Anda.</p></div><span className="stage-label"><span className="stage-dot"/> DEVELOPMENT v0.6</span></div>
    {error && <div className="error"><AlertCircle size={18}/>{error}</div>}
    <div className="metric-grid">{stats.map(s=><div className="metric" key={s.label}><div className={'metric-icon '+s.shade}><s.icon size={21}/></div><div className="metric-value">{shortNumber(s.v)}<span>{s.suffix}</span></div><div className="metric-label">{s.label}</div><div className="metric-line"/></div>)}</div>
    <div className="dashboard-grid">
      <div className="panel distribution"><div className="panel-head"><div><h3>Distribusi Unit per Site</h3><p>Komposisi unit berdasarkan site administratif</p></div><Layers3 size={19}/></div>
      {bySite.length ? <div className="distribution-list">{bySite.map(site=><div className="dist-item" key={site.name}><div className="dist-label"><span>{site.name}</span><b>{site.units} unit</b></div><div className="track"><div className="track-fill" style={{width:`${site.units/maxUnits*100}%`}}/></div></div>)}</div> : <EmptyText text="Master site belum tersedia."/>}</div>
      <div className="panel coverage"><div className="panel-head"><div><h3>Ringkasan Database</h3><p>Kelengkapan tahap fondasi aplikasi</p></div><ShieldCheck size={19}/></div>
        <div className="coverage-list"><div><span><Check size={16}/> Master Site</span><strong>{data.sites.length} data</strong></div><div><span><Check size={16}/> Departemen</span><strong>{data.departments.length} data</strong></div><div><span><Check size={16}/> Unit Aktif</span><strong>{activeUnits} unit</strong></div><div><span><Check size={16}/> Stasiun & Tangki</span><strong>{data.fuel_stations.length} / {data.fuel_tanks.length}</strong></div></div>
        <button className="inline-action" onClick={()=>onNavigate('units')}>Kelola Master Unit <ArrowRight size={15}/></button>
      </div>
    </div>
    <div className="dashboard-grid lower">
      <div className="panel"><div className="panel-head"><div><h3>Akses Anda</h3><p>Role terverifikasi dari akun Supabase</p></div><Users size={19}/></div><div className="role-pills">{roles.map(r=><span key={r}>{roleLabels[r]||r}</span>)}</div><p className="subcopy">Akses penambahan/perubahan dibatasi oleh kebijakan database sesuai role.</p></div>
      <div className="panel"><div className="panel-head"><div><h3>Modul Berikutnya</h3><p>Ringkasan modul lanjutan</p></div><Gauge size={19}/></div><div className="next-list"><span><FileClock size={17}/> Voucher & Approval</span><span><Truck size={17}/> Transaksi dan Mutasi Stok</span><span><Activity size={17}/> Fuel Efficiency km/L & L/HM</span></div><div className="note-strip">Dashboard ini menampilkan data master. Stok awal dan realisasi pengisian dikelola pada menu Saldo Awal Tangki dan Antrean Pengisian BBM; tidak ada angka simulasi.</div></div>
    </div>
  </div>
}
function EmptyText({text}:{text:string}){return <div className="empty"><Database size={27}/><strong>Belum ada data</strong><p>{text}</p></div>}

function MasterPage({table,data,roles,onReload,loadError,loading,archiveReady}: {table:TableKey; data:DataMap; roles:string[];onReload:()=>Promise<void>;loadError:string;loading:boolean;archiveReady:boolean}) {
  const [query,setQuery]=useState('')
  const [unitTypeFilter,setUnitTypeFilter]=useState('')
  const [unitStep,setUnitStep]=useState(0)
  const [siteFilter,setSiteFilter]=useState('')
  const [locationFilter,setLocationFilter]=useState('')
  const [showImport,setShowImport]=useState(false)
  const [qrRow,setQrRow]=useState<DataRow|null>(null)
  const [archiveBusy,setArchiveBusy]=useState('')
  const [archiveMessage,setArchiveMessage]=useState('')
  const [archiveError,setArchiveError]=useState('')
  const canArchive=table==='units'&&roles.includes('APP_ADMIN')
  const [page,setPage]=useState(1)
  const [deptFilter,setDeptFilter]=useState('')
  const [modal,setModal]=useState<DataRow|null>(null)
  const [editing,setEditing]=useState(false)
  const [saving,setSaving]=useState(false)
  const [formError,setFormError]=useState('')
  const [form,setForm]=useState<Record<string,string|boolean>>({})
  const writing = canWrite(roles,table)
  const qrAllowed = table==='units' && roles.some(r=>['APP_ADMIN','CENTRAL_LOGISTICS_ADMIN','HEAD_LOGISTICS'].includes(r))
  const rows = data[table]
  const pageSize=table==='units'?10:50
  const unitKinds=[{value:'',label:'Semua'},{value:'LV',label:'Light Vehicle'},{value:'HEAVY_EQUIPMENT',label:'Alat Berat'},{value:'GENSET',label:'Genset'},{value:'OTHER',label:'Lainnya'}]
  const findDisplay = useCallback((ref:TableKey,id:unknown) => {
    const r=data[ref].find(x=>x.id===id)
    if (!r) return id==null?'—':String(id).slice(0,8)
    return textValue(r,'name') || textValue(r,'unit_code') || textValue(r,'code') || String(id)
  },[data])
  const filtered = useMemo(() => rows.filter(row => {
    const vals=listingColumns[table].map(k=>[row[k],k.endsWith('_id') ? findDisplay(k==='site_id'?'sites':k==='department_id'?'departments':'fuel_stations',row[k]):''].join(' ')).join(' ')
    const match=vals.toLowerCase().includes(query.toLowerCase())
    return match && (table!=='units'||(!siteFilter||row.site_id===siteFilter)&&(!deptFilter||row.department_id===deptFilter)&&(!locationFilter||row.current_location===locationFilter)&&(!unitTypeFilter||row.unit_type===unitTypeFilter))
  }), [rows,query,table,siteFilter,deptFilter,locationFilter,unitTypeFilter,findDisplay])
  useEffect(()=>setPage(1),[query,siteFilter,deptFilter,locationFilter,unitTypeFilter,table])
  const totalPages=Math.max(1,Math.ceil(filtered.length/pageSize))
  const currentPage=Math.min(page,totalPages)
  function openModal(r?:DataRow) {
    const editable=Boolean(r); setEditing(editable); setModal(r||{}); setFormError('');setUnitStep(0)
    const initial:Record<string,string|boolean>={}
    for(const f of fieldSets[table]){
      const orig=r?.[f.name]
      if (f.kind==='boolean') initial[f.name]=orig===undefined?(table==='units'?false:true):Boolean(orig)
      else if(orig!=null) initial[f.name]=String(orig)
      else if(f.name==='tank_type') initial[f.name]='MAIN'
      else if(f.name==='unit_type') initial[f.name]='LV'
      else if(f.name==='meter_type') initial[f.name]='KM'
      else if(f.name==='minimum_stock_liters') initial[f.name]='0'
      else initial[f.name]=''
    }
    setForm(initial)
  }
  function changeField(name:string,value:string|boolean){
    setForm(s=>{
      if(name==='unit_type'){
        const meter=value==='LV'?'KM':value==='OTHER'?'NONE':'HM'
        return {...s,[name]:value,meter_type:meter}
      }
      return {...s,[name]:value}
    })
  }
  function advanceUnitStep(e:FormEvent){
    e.preventDefault()
    setFormError('')
    const namesForStep=unitStep===0?
      ['unit_code','unit_type','unit_number','registration_plate','brand','model','meter_type']:
      ['site_id','department_id','current_location','is_active']
    const missing=fieldSets.units.find(f=>f.required&&namesForStep.includes(f.name)&&(form[f.name]===''||form[f.name]===undefined||form[f.name]===null))
    if(missing){setFormError(missing.label+' wajib diisi.');return}
    if(unitStep===0&&!editing&&rows.some(r=>String(r.unit_code).toLowerCase()===String(form.unit_code||'').trim().toLowerCase())){
      setFormError('Kode unit sudah digunakan.');return
    }
    setUnitStep(s=>Math.min(2,s+1))
  }
  async function save(e:FormEvent){
    e.preventDefault()
    if (!supabase) return
    setSaving(true); setFormError('')
    const payload:Record<string,unknown>={}
    for (const f of fieldSets[table]) {
      if(editing && f.locked) continue
      const value=form[f.name]
      if(f.required && (value==='' || value===undefined || value===null)) {setFormError(`${f.label} wajib diisi.`);setSaving(false);return}
      if(f.kind==='boolean') payload[f.name]=Boolean(value)
      else if(f.kind==='number') payload[f.name]=value===''?null:Number(value)
      else payload[f.name]=value===''?null:String(value).trim()
    }
    if(table==='fuel_tanks'&&Number(payload.minimum_stock_liters)>Number(payload.capacity_liters||form.capacity_liters)){
      setFormError('Batas minimum stok tidak boleh melebihi kapasitas tangki.');setSaving(false);return
    }
    if(table==='fuel_stations'){
      const lat=payload.latitude,lon=payload.longitude,radius=payload.gps_radius_m
      if((lat===null)!==(lon===null)||(lat!==null&&(!Number.isFinite(Number(lat))||Math.abs(Number(lat))>90))||(lon!==null&&(!Number.isFinite(Number(lon))||Math.abs(Number(lon))>180))||(radius!==null&&(!Number.isFinite(Number(radius))||Number(radius)<=0||!Number.isInteger(radius)))){setFormError('Koordinat harus berpasangan dan valid; radius harus bilangan bulat positif.');setSaving(false);return}
    }
    if(table==='units'){
      const active=Boolean(payload.is_active)
      const dep=payload.department_id ?? form.department_id
      if(active && !dep){setFormError('Unit aktif wajib memiliki departemen pemilik.');setSaving(false);return}
      if(active && !data.site_departments.some(r=>r.site_id===payload.site_id && r.department_id===dep && r.is_active===true)){
        setFormError('Relasi Site dan Departemen pemilik belum aktif. Periksa menu Relasi Site & Dept, lalu muat ulang data.');setSaving(false);return
      }
    }
    try{
      let res
      if(editing){
        const original = modal || {}
        const changed = Object.fromEntries(Object.entries(payload).filter(([key,value])=>{
          const before = original[key]
          if (typeof value === 'number') return before == null || Number(before)!==value
          if (typeof value === 'boolean') return before!==value
          return String(before??'')!==String(value??'')
        }))
        if(!Object.keys(changed).length){setModal(null);return}
        if(table==='site_departments') res=await supabase.from(table).update(changed).eq('site_id',textValue(original,'site_id')).eq('department_id',textValue(original,'department_id')).select('site_id')
        else res=await supabase.from(table).update(changed).eq('id',textValue(original,'id')).select('id')
        if(!res.error && (!Array.isArray(res.data)||res.data.length!==1)) throw new Error('Tidak ada satu data yang berhasil diperbarui. Periksa hak akses akun dan status data.')
      } else res=await supabase.from(table).insert(payload)
      if(res.error) throw res.error
      setModal(null)
      await onReload()
    } catch(err){setFormError('Gagal menyimpan: '+readableError(err))}
    finally{setSaving(false)}
  }
  async function archiveUnit(row:DataRow){
    const client=supabase
    if(!client||!canArchive||!archiveReady||archiveBusy)return
    if(!window.confirm('Hapus kendaraan '+String(row.unit_code)+' dari daftar operasional? Unit akan dinonaktifkan dan disimpan dalam arsip audit. QR tidak berlaku untuk pengisian.'))return
    setArchiveBusy(String(row.id));setArchiveError('');setArchiveMessage('')
    try{
      const {error}=await client.rpc('hrb_archive_record',{p_kind:'unit',p_id:String(row.id)})
      if(error)throw error
      setArchiveMessage('Kendaraan berhasil diarsipkan.')
      await onReload()
    }catch(e){setArchiveError('Gagal menghapus kendaraan: '+readableError(e))}
    finally{setArchiveBusy('')}
  }
  function display(row:DataRow,key:string){
    if(key==='is_active') return <span className={'state-tag '+(row[key]?'on':'off')}><span className="state-dot"/>{row[key]?'Aktif':'Nonaktif'}</span>
    if(key==='site_id') return findDisplay('sites',row[key])
    if(key==='department_id') return findDisplay('departments',row[key])
    if(key==='station_id') return findDisplay('fuel_stations',row[key])
    if(key==='tank_type') return row[key]==='MAIN'?'Utama':'Cadangan'
    if(key==='unit_type') return ({LV:'LV',HEAVY_EQUIPMENT:'Alat Berat',GENSET:'Genset',OTHER:'Lainnya'} as Record<string,string>)[String(row[key])]||String(row[key])
    if(key==='capacity_liters'||key==='minimum_stock_liters') return `${shortNumber(Number(row[key])||0)} L`
    return row[key]==null?'—':String(row[key])
  }
  function refOptions(ref:TableKey) {return data[ref].map(row=>({value:String(row.id),label: textValue(row,'name')+(textValue(row,'code')?` (${textValue(row,'code')})`:'')}))}
  const formFields=table==='units' ? unitStep===2?[]:fieldSets.units.filter(f=>(unitStep===0?
      ['unit_code','unit_type','unit_number','registration_plate','brand','model','meter_type']:
      ['site_id','department_id','current_location','is_active']).includes(f.name)) : fieldSets[table]
  return <div className={'page-content '+(table==='units'?'v06-units-page':'')}>
    <div className={'page-title '+(table==='units'?'v06-unit-hero':'')}><div><div className="eyebrow">MASTER DATA</div><h1>{names[table]}</h1><p>{descriptions[table]}</p></div>
    {writing&& <div className="tool-actions">{importable(table)&&<button className="btn outline" disabled={loading||!!loadError} title={loadError?"Muat ulang master data terlebih dahulu":"Import Excel"} onClick={()=>setShowImport(true)}>Import Excel</button>}<button className="btn primary" onClick={()=>openModal()}><Plus size={18}/>Tambah Data</button></div>}</div>
    {table==='units'&&<div className="v06-unit-summary">
      <div className="v06-unit-stat"><div className="v06-unit-stat-icon"><CarFront size={22}/></div><div><span className="v06-stat-title">Total Unit</span><strong>{rows.length}</strong></div></div>
      <div className="v06-unit-stat"><div className="v06-unit-stat-icon"><Check size={22}/></div><div><span className="v06-stat-title">Unit Aktif</span><strong>{rows.filter(r=>r.is_active===true).length}</strong></div></div>
      <div className="v06-unit-stat"><div className="v06-unit-stat-icon"><AlertCircle size={22}/></div><div><span className="v06-stat-title">Unit Nonaktif</span><strong>{rows.filter(r=>r.is_active!==true).length}</strong></div></div>
      <div className="v06-unit-stat"><div className="v06-unit-stat-icon"><Building2 size={22}/></div><div><span className="v06-stat-title">Total Departemen</span><strong>{data.departments.length}</strong></div></div>
    </div>}
    {loadError&&<div className="error" role="alert">{loadError}</div>}
    {archiveError&&<div className="error" role="alert">{archiveError}</div>}{archiveMessage&&<div className="info-note" role="status">{archiveMessage}</div>}{canArchive&&!archiveReady&&<div className="info-note">Fitur hapus menunggu pemasangan SQL arsip.</div>}
    <div className={'panel master-panel '+(table==='units'?'v06-unit-master-panel':'')}>
      <div className="master-toolbar"><div className="search-field"><Search size={18}/><input aria-label="Cari master data" placeholder="Cari data master..." value={query} onChange={e=>setQuery(e.target.value)}/></div>
        {table==='units'&&<><select value={siteFilter} onChange={e=>setSiteFilter(e.target.value)} aria-label="Filter site"><option value="">Semua Site</option>{data.sites.map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</select>
          <select value={deptFilter} onChange={e=>setDeptFilter(e.target.value)} aria-label="Filter departemen"><option value="">Semua Departemen</option>{data.departments.map(d=><option key={String(d.id)} value={String(d.id)}>{String(d.name)}</option>)}</select><select aria-label="Filter lokasi unit" value={locationFilter} onChange={e=>setLocationFilter(e.target.value)}><option value="">Semua Lokasi</option>{Array.from(new Set(data.units.map(r=>textValue(r,"current_location")).filter(Boolean))).sort().map(l=><option key={l} value={l}>{l}</option>)}</select></>}
        <span className="results-count">{filtered.length} data</span></div>
      {table==='units'&&<div className="v06-unit-type-filter" aria-label="Filter jenis unit">{unitKinds.map(kind=><button key={kind.value} className={'v06-type-chip '+(unitTypeFilter===kind.value?'active':'')} onClick={()=>setUnitTypeFilter(kind.value)}>{kind.label}<span>{kind.value?rows.filter(r=>r.unit_type===kind.value).length:rows.length}</span></button>)}</div>}
      {filtered.length ? <div className={'table-scroll '+(table==='units'?'v06-unit-table-scroll':'')}><table className="data-table"><thead><tr>{listingColumns[table].map(k=><th key={k}>{pretty(k)}</th>)}{(writing||qrAllowed)&&<th className="right">Aksi</th>}</tr></thead>
      <tbody>{filtered.slice((currentPage-1)*pageSize,currentPage*pageSize).map((row,i)=><tr key={String(row.id||`${row.site_id}-${row.department_id}-${i}`)}>{listingColumns[table].map((key,j)=><td key={key} className={j===0?'primary-cell':''}>{display(row,key)}</td>)}{(writing||qrAllowed)&&<td className="right">{qrAllowed&&row.id!=null&&<button className="small-action qr-action" onClick={()=>setQrRow(row)}>QR Label</button>}{writing&&<button className="small-action" onClick={()=>openModal(row)}>Edit <ArrowUpRight size={14}/></button>}{canArchive&&<button className="small-action" style={{color:'#b43a32',marginLeft:5}} disabled={!archiveReady||!!archiveBusy||loading} title="Hapus dari daftar (arsip audit)" onClick={()=>void archiveUnit(row)}>{archiveBusy===String(row.id)?'Memproses...':'Hapus'}</button>}</td>}</tr>)}</tbody></table></div> : <EmptyText text={rows.length?'Tidak ada data yang sesuai filter.':'Belum ada data. Gunakan Tambah Data untuk memulai.'}/>}
      {table==='units'&&filtered.length>0&&<div className="v06-mobile-unit-list">
        {filtered.slice((currentPage-1)*pageSize,currentPage*pageSize).map(row=><article className="v06-mobile-unit-card" key={String(row.id)}>
          <div className={'v06-mobile-unit-type '+(row.unit_type==='HEAVY_EQUIPMENT'?'heavy':row.unit_type==='GENSET'?'genset':row.unit_type==='OTHER'?'other':'')}>{row.unit_type==='HEAVY_EQUIPMENT'?'HE':row.unit_type==='GENSET'?'GS':row.unit_type==='OTHER'?'OT':'LV'}</div>
          <div className="v06-mobile-unit-content">
            <div className="v06-mobile-unit-head"><strong>{textValue(row,'unit_code')}</strong><span className={'state-tag '+(row.is_active?'on':'off')}><span className="state-dot"/>{row.is_active?'Aktif':'Nonaktif'}</span></div>
            <div className="v06-mobile-unit-plate">{textValue(row,'registration_plate')||textValue(row,'unit_number')||'Tanpa nomor polisi'}</div>
            <div className="v06-mobile-unit-meta">{findDisplay('departments',row.department_id)} · {findDisplay('sites',row.site_id)}</div>
            <div className="v06-mobile-unit-meta">{textValue(row,'current_location')||'Lokasi belum diisi'}</div>
            {(writing||qrAllowed)&&<div className="v06-mobile-unit-actions">
              {qrAllowed&&<button className="small-action qr-action" onClick={()=>setQrRow(row)}>QR Label</button>}
              {writing&&<button className="small-action" onClick={()=>openModal(row)}>Edit <ArrowUpRight size={13}/></button>}
              {canArchive&&<button className="small-action" style={{color:'#b43a32'}} disabled={!archiveReady||!!archiveBusy||loading} onClick={()=>void archiveUnit(row)}>{archiveBusy===String(row.id)?'Memproses...':'Hapus'}</button>}
            </div>}
          </div>
        </article>)}
      </div>}
    </div>
    {filtered.length>pageSize&&<div className="tool-pagination"><button className="btn outline" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Sebelumnya</button><span>Halaman {currentPage} / {totalPages}</span><button className="btn outline" disabled={currentPage===totalPages} onClick={()=>setPage(currentPage+1)}>Berikutnya</button></div>}
    {showImport&&writing&&importable(table)&&<ImportDialog table={table} data={data} onClose={()=>setShowImport(false)} onReload={onReload}/>}
    {qrRow&&qrAllowed&&<QrDialog row={qrRow} onClose={()=>setQrRow(null)}/>}
    <div className="info-note"><ShieldCheck size={18}/><p>{writing?'Perubahan Anda dikendalikan oleh RLS dan tercatat pada audit master data.':'Akun Anda hanya memiliki akses baca pada modul ini.'} Saldo tangki, token QR, dan histori transaksi tidak dapat diedit melalui Master Data.</p></div>
    {modal!==null&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setModal(null)}}><div className={'modal '+(table==='units'?'v06-unit-modal':'')} role="dialog" aria-modal="true" aria-label={editing?'Edit Data':'Tambah Data'}>
      <div className="modal-header"><div><div className="eyebrow">{editing?'PERBARUI MASTER':'DATA BARU'}</div><h2>{names[table]}</h2></div><button className="icon-button" onClick={()=>setModal(null)} disabled={saving} aria-label="Tutup"><X size={19}/></button></div>
      {table==='units'&&<div className="v06-unit-steps">
        {['Data Unit','Penempatan','Konfirmasi'].map((name,i)=><div key={name} className={i===unitStep?'active':i<unitStep?'done':''}><i>{i<unitStep?'✓':i+1}</i>{name}</div>)}
      </div>}
      <form onSubmit={table==='units'&&unitStep<2?advanceUnitStep:save}><div className="modal-body">
        {table==='units'&&<h3 className="v06-unit-step-heading">{unitStep===0?'Data Kendaraan / Mesin':unitStep===1?'Penempatan Unit':'Konfirmasi Data'}</h3>}
        <div className="form-grid">{table==='fuel_stations'&&<GpsCapture onPosition={(lat,lon)=>setForm(f=>({...f,latitude:lat,longitude:lon}))}/>}{formFields.map(f=>{
        const val=form[f.name]
        const disabled=Boolean(editing&&f.locked)
        return <label key={f.name} className={(f.name==='name'||f.name==='current_location'||f.name==='description'?'wide ':'')+'form-field'}>
          <span>{f.label}{f.required&&<b className="required"> *</b>}</span>
          {f.kind==='boolean'?<div className="switch-row"><input type="checkbox" checked={Boolean(val)} onChange={e=>changeField(f.name,e.target.checked)}/><span>{val?'Aktif':'Nonaktif'}</span></div>:
          f.kind==='select'?<select value={String(val??'')} disabled={disabled} required={f.required} onChange={e=>changeField(f.name,e.target.value)}>
            <option value="">— Pilih {f.label} —</option>{(f.ref?refOptions(f.ref):f.choices||[]).map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
          </select>:<input type={f.kind==='number'?'number':'text'} step={f.kind==='number'?'any':undefined} required={f.required} disabled={disabled} value={String(val??'')} onChange={e=>changeField(f.name,e.target.value)} placeholder={f.label}/>}
          {f.hint&&<small>{f.hint}</small>}
        </label>
      })}</div>
      {table==='units'&&unitStep===2&&<div className="v06-unit-review">{fieldSets.units.map(f=><div key={f.name}><span>{f.label}</span><strong>{f.kind==='boolean'?(form[f.name]?'Aktif':'Nonaktif'):f.ref?findDisplay(f.ref,form[f.name]):String(form[f.name]||'—')}</strong></div>)}</div>}
      {formError&&<div className="error"><AlertCircle size={16}/>{formError}</div>}</div><div className="modal-footer"><button type="button" className="btn outline" onClick={()=>{if(table==='units'&&unitStep>0){setFormError('');setUnitStep(s=>s-1)}else setModal(null)}} disabled={saving}>{table==='units'&&unitStep>0?'Kembali':'Batal'}</button><button type="submit" className="btn primary" disabled={saving}>{saving?'Menyimpan...':table==='units'&&unitStep<2?'Lanjutkan':editing?'Simpan Perubahan':'Tambah Data'}<Check size={17}/></button></div></form>
    </div></div>}
    {table==='units'&&writing&&<button className="v06-unit-add-fab" onClick={()=>openModal()} aria-label="Tambah kendaraan atau mesin"><Plus size={24}/></button>}
  </div>
}


type AdminAccount = {
  id: string; email: string; created_at: string
  profile: {full_name:string;employee_code:string|null;is_active:boolean;site_id:string|null;department_id:string|null}|null
  roles: {role_code:string;site_id:string|null;station_id:string|null;is_active:boolean}[]
}

function AccountsPage({data, currentId}: {data:DataMap;currentId:string}) {
  const [records,setRecords]=useState<AdminAccount[]>([])
  const [accountArchiveReady,setAccountArchiveReady]=useState(false)
  const [archivedIds,setArchivedIds]=useState<string[]>([])
  const [showArchived,setShowArchived]=useState(false)
  const [page,setPage]=useState(1)
  const [hasMore,setHasMore]=useState(false)
  const [busy,setBusy]=useState(false)
  const [working,setWorking]=useState('')
  const [error,setError]=useState('')
  const [success,setSuccess]=useState('')
  const [query,setQuery]=useState('')
  const [showInvite,setShowInvite]=useState(false)
  const [repairTarget,setRepairTarget]=useState<AdminAccount|null>(null)
  const [editTarget,setEditTarget]=useState<AdminAccount|null>(null)
  const [form,setForm]=useState({email:'',full_name:'',employee_code:'',role_code:'DRIVER_OPERATOR',site_id:'',department_id:'',station_id:''})
  const isHeadLogistics = form.role_code==='HEAD_LOGISTICS'
  const isSiteApprover = form.role_code==='DEPARTMENT_APPROVER'
  const canSite = form.role_code==='SITE_LOGISTICS_ADMIN'||isSiteApprover
  const canStation = form.role_code==='FUEL_ATTENDANT'
  const siteName=(id:string|null)=>String(data.sites.find(s=>s.id===id)?.name || '—')
  const deptName=(id:string|null)=>String(data.departments.find(s=>s.id===id)?.name || '—')
  const stationName=(id:string|null)=>String(data.fuel_stations.find(s=>s.id===id)?.name || '—')
  const loadAccounts=useCallback(async()=>{
    const client=supabase
    if(!client)return
    setBusy(true);setError('')
    try {
      const {data:response,error:apiError}=await client.functions.invoke('hrb-user-admin',{body:{action:'list',page}})
      if(apiError)throw new Error(await accountApiError(apiError))
      const result=response as {users?:AdminAccount[];hasMore?:boolean;error?:string}
      if(result.error)throw new Error(result.error)
      const users=Array.isArray(result.users)?result.users:[]
      setAccountArchiveReady(false)
      setArchivedIds([])
      const archived=await client.rpc('hrb_archived_employee_ids',{p_ids:users.map(x=>x.id)})
      if(archived.error){
        if(archived.error.code!=='PGRST202')throw archived.error
        setRecords(users)
      }else{
        const ids=Array.isArray(archived.data)?archived.data.filter((x:unknown):x is string=>typeof x==='string'):[]
        setArchivedIds(ids)
        setRecords(users)
        setAccountArchiveReady(true)
      }
      setHasMore(Boolean(result.hasMore))
    }catch(err){setError('Tidak dapat memuat akun. Pastikan Edge Function hrb-user-admin sudah dipasang. '+(err instanceof Error?err.message:String(err)))}
    finally{setBusy(false)}
  },[page])
  useEffect(()=>{void loadAccounts()},[loadAccounts])
  const archivedSet=new Set(archivedIds)
  const filtered=records.filter(r=>(showArchived?archivedSet.has(r.id):!archivedSet.has(r.id)) && [r.email,r.profile?.full_name,r.profile?.employee_code,...r.roles.map(x=>x.role_code)].join(' ').toLowerCase().includes(query.toLowerCase()))
  function openOrphanRepair(row:AdminAccount){
    if(row.profile||row.roles.length||row.id===currentId)return
    setError('');setSuccess('');setRepairTarget(row)
    setForm({email:row.email,full_name:'',employee_code:'',role_code:'DRIVER_OPERATOR',site_id:'',department_id:'',station_id:''})
    setShowInvite(true)
  }
  function openAccountEdit(row:AdminAccount){
    if(!row.profile||row.id===currentId||row.roles.some(x=>x.role_code==='APP_ADMIN'))return
    const activeRoles=row.roles.filter(x=>x.is_active)
    if(activeRoles.length!==1){setError('Akun ini memiliki jumlah role aktif tidak standar. Periksa hak akses sebelum mengedit.');return}
    const role=activeRoles[0]
    setError('');setSuccess('');setRepairTarget(null);setEditTarget(row)
    setForm({email:row.email,full_name:row.profile.full_name,employee_code:row.profile.employee_code||'',
      role_code:role.role_code,site_id:role.role_code==='HEAD_LOGISTICS'?'':row.profile.site_id||role.site_id||'',
      department_id:['HEAD_LOGISTICS','DEPARTMENT_APPROVER'].includes(role.role_code)?'':row.profile.department_id||'',station_id:role.station_id||''})
    setShowInvite(true)
  }
  function closeAccountForm(){
    if(working)return
    setShowInvite(false);setRepairTarget(null);setEditTarget(null)
  }
  async function submitInvite(e:FormEvent){
    e.preventDefault(); const client=supabase;if(!client||working)return
    // HEAD_LOGISTICS always has company-wide scope; never submit site/department from a stale form.
    const siteForSave=isHeadLogistics?null:form.site_id||null
    const departmentForSave=isHeadLogistics||isSiteApprover?null:form.department_id||null
    const stationForSave=isHeadLogistics?null:form.station_id||null
    setWorking('invite');setError('');setSuccess('')
    try {
      if(editTarget){
        if(editTarget.id===currentId||!editTarget.profile||editTarget.roles.some(x=>x.role_code==='APP_ADMIN'))throw new Error('Akun Administrator tidak dapat diedit.')
        const oldRole=editTarget.roles.find(x=>x.is_active)?.role_code
        const newRole=form.role_code
        const changingRole=oldRole!==newRole
        if(!window.confirm('Simpan perubahan akun '+editTarget.profile.full_name+'?'+(changingRole?'\n\nHak akses lama akan dinonaktifkan dan diganti. Pemetaan atasan lama juga dinonaktifkan jika perlu.':'')))return
        const {data:saved,error:editError}=await client.rpc('hrb_edit_employee_account',{
          p_user_id:editTarget.id,p_full_name:form.full_name.trim(),
          p_employee_code:form.employee_code.trim()||null,p_role:newRole,
          p_site:siteForSave,p_department:departmentForSave,
          p_station:stationForSave
        })
        if(editError){
          if(editError.code==='PGRST202')throw new Error('Fitur Edit Akun belum diaktifkan di Supabase. Jalankan SQL edit employee terlebih dahulu.')
          throw editError
        }
        if(saved!==true)throw new Error('Database belum mengonfirmasi perubahan akun.')
        setSuccess('Data profil, role, dan penugasan karyawan berhasil diperbarui. Periksa ulang pemetaan atasan jika ada perubahan kewenangan.')
        setShowInvite(false);setEditTarget(null)
        setForm({email:'',full_name:'',employee_code:'',role_code:'DRIVER_OPERATOR',site_id:'',department_id:'',station_id:''})
        if(page===1)await loadAccounts();else setPage(1)
        return
      }
      if(repairTarget){
        if(repairTarget.profile||repairTarget.roles.length)throw new Error('Akun sudah memiliki profil atau role. Periksa data ulang.')
        if(!window.confirm('Lengkapi profil untuk akun '+repairTarget.email+'? Pastikan identitas dan role karyawan sudah diverifikasi.'))return
        const {data:completed,error:repairError}=await client.rpc('hrb_complete_orphan_account',{
          p_user_id:repairTarget.id,p_email:repairTarget.email,p_full_name:form.full_name.trim(),
          p_employee_code:form.employee_code.trim()||null,p_role:form.role_code,
          p_site:siteForSave,p_department:departmentForSave,
          p_station:stationForSave
        })
        if(repairError){
          if(repairError.code==='PGRST202')throw new Error('Fitur belum aktif. Administrator perlu menjalankan SQL perbaikan akun terlebih dahulu.')
          throw repairError
        }
        if(completed!==true)throw new Error('Penyimpanan profil belum dikonfirmasi oleh database.')
        setSuccess('Profil dan role akun berhasil dilengkapi. Karyawan dapat login setelah aktivasi email/password selesai. Periksa role dan lingkup akses.')
        setShowInvite(false);setRepairTarget(null)
        setForm({email:'',full_name:'',employee_code:'',role_code:'DRIVER_OPERATOR',site_id:'',department_id:'',station_id:''})
        if(page===1)await loadAccounts();else setPage(1)
        return
      }
      // Exact email lookup runs server-side with APP_ADMIN authorization.
      const existing=await client.rpc('hrb_find_registered_email',{p_email:form.email.trim().toLowerCase()})
      if(existing.error && existing.error.code!=='PGRST202')throw existing.error
      if(!existing.error && existing.data){
        const old=existing.data as {id:string;status:string;full_name:string|null}
        if(old.status==='ORPHAN'){
          if(!window.confirm('Email ini sudah punya akun Auth namun belum memiliki profil/role. Pastikan akun ini milik orang yang sama. Lengkapi tanpa mengundang ulang?'))return
          const fix=await client.rpc('hrb_complete_orphan_account',{
            p_user_id:old.id,p_email:form.email.trim().toLowerCase(),
            p_full_name:form.full_name.trim(),p_employee_code:form.employee_code.trim()||null,
            p_role:form.role_code,p_site:siteForSave,p_department:departmentForSave,p_station:stationForSave
          })
          if(fix.error)throw fix.error
          if(fix.data!==true)throw new Error('Database belum mengonfirmasi perubahan profil.')
          setSuccess('Akun Auth lama berhasil dilengkapi profil dan role, tanpa membuat akun duplikat.')
          setShowInvite(false)
          setForm({email:'',full_name:'',employee_code:'',role_code:'DRIVER_OPERATOR',site_id:'',department_id:'',station_id:''})
          if(page===1)await loadAccounts();else setPage(1)
          return
        }
        if(old.status==='ACTIVE')throw new Error('Email sudah dimiliki akun aktif'+(old.full_name?' ('+old.full_name+')':'')+'. Gunakan Edit Akun, bukan Tambah Karyawan.')
        if(old.status==='NEEDS_REVIEW')throw new Error('Akun Auth tersedia tetapi profil/role tidak konsisten. Periksa Authentication, profiles dan user_roles terlebih dahulu.')
        // ARCHIVED is handled by the existing same-identity restore flow below.
      }
      const lookup=await client.rpc('hrb_lookup_archived_employee',{p_email:form.email.trim().toLowerCase()})
      if(lookup.error && lookup.error.code!=='PGRST202')throw lookup.error
      if(!lookup.error && lookup.data){
        const archived=lookup.data as {id:string;full_name:string;employee_code:string|null}
        if(!window.confirm('Email ini milik akun yang telah diarsipkan: '+archived.full_name+' (kode: '+(archived.employee_code||'—')+').\n\nPastikan ini orang yang sama, bukan pemilik email baru. Aktifkan kembali akun lama dengan role dan lingkup yang dipilih? Pemetaan persetujuan lama akan dinonaktifkan.'))return
        const restored=await client.rpc('hrb_restore_archived_employee',{
          p_id:archived.id,p_email:form.email.trim().toLowerCase(),p_full_name:form.full_name,
          p_employee_code:form.employee_code||null,p_role:form.role_code,p_site:siteForSave,
          p_department:departmentForSave,p_station:stationForSave})
        if(restored.error)throw restored.error
        if(restored.data!==true)throw new Error('Pemulihan akun belum berhasil.')
        setSuccess('Akun lama berhasil diaktifkan kembali. Karyawan dapat login dengan password sebelumnya atau gunakan Lupa password untuk membuat password baru. Tetapkan ulang pemetaan atasan jika diperlukan.')
        setShowInvite(false)
        setForm({email:'',full_name:'',employee_code:'',role_code:'DRIVER_OPERATOR',site_id:'',department_id:'',station_id:''})
        if(page===1)await loadAccounts();else setPage(1)
        return
      }
      const {data:response,error:apiError}=await client.functions.invoke('hrb-user-admin',{body:{action:'invite',...form,
        site_id:siteForSave,department_id:departmentForSave,station_id:stationForSave}})
      if(apiError){
        const why=await accountApiError(apiError)
        if(/already been registered|user already registered|email_exists|user_already_exists/i.test(why))
          throw new Error('Email sudah terdaftar di Supabase Auth. Tidak boleh diundang kembali. Gunakan Edit, Lengkapi Profil, atau Pulihkan Akun sesuai hasil pemeriksaan. '+why)
        throw new Error(why)
      }
      const result=response as {error?:string;message?:string}
      if(result.error)throw new Error(result.error)
      setSuccess(result.message||'Undangan berhasil dikirim')
      setShowInvite(false)
      setForm({email:'',full_name:'',employee_code:'',role_code:'DRIVER_OPERATOR',site_id:'',department_id:'',station_id:''})
      await loadAccounts()
    } catch(err){setError(readableError(err))}
    finally{setWorking('')}
  }
  async function deleteEmployeeAuth(row:AdminAccount){
    const client=supabase
    if(!client||working||busy||row.id===currentId||row.roles.some(x=>x.role_code==='APP_ADMIN'))return
    const verify=window.prompt('PERINGATAN: penghapusan permanen tidak dapat dibatalkan. Akun Supabase Authentication akan dihapus dan email dapat didaftarkan lagi jika tidak memiliki histori.\n\nKetik alamat email secara lengkap untuk konfirmasi:\n'+row.email)
    if(verify===null)return
    if(verify.trim().toLowerCase()!==row.email.trim().toLowerCase()){
      setError('Konfirmasi email tidak cocok. Tidak ada akun yang dihapus.');return
    }
    setWorking(row.id);setError('');setSuccess('')
    try{
      const {data:reply,error:apiError}=await client.functions.invoke('hrb-user-delete',{body:{
        action:'delete',user_id:row.id,confirm_email:verify.trim().toLowerCase()
      }})
      if(apiError)throw new Error(await accountApiError(apiError))
      const result=reply as {success?:boolean;error?:string;message?:string;warning?:string}
      if(result.error||!result.success)throw new Error(result.error||'Backend belum mengonfirmasi penghapusan Supabase Auth.')
      setSuccess((result.message||'Akun Supabase Auth berhasil dihapus secara permanen.')+(result.warning?' '+result.warning:''))
      await loadAccounts()
    }catch(err){
      setError('Hapus permanen gagal: '+readableError(err)+'. Jika akun memiliki histori transaksi, gunakan Arsipkan dan pulihkan akun tersebut ketika diperlukan.')
    }finally{setWorking('')}
  }
  async function archiveEmployee(row:AdminAccount){
    const client=supabase
    if(!client||!accountArchiveReady||working||row.id===currentId||!row.profile||row.roles.some(x=>x.role_code==='APP_ADMIN'))return
    if(!window.confirm('Arsipkan akun '+row.profile.full_name+'? Akses dinonaktifkan, tetapi email tetap terdaftar di Supabase Auth agar histori tidak hilang.'))return
    setWorking(row.id);setError('');setSuccess('')
    try{
      const {error}=await client.rpc('hrb_archive_record',{p_kind:'employee',p_id:row.id})
      if(error)throw error
      setSuccess('Akun karyawan berhasil diarsipkan. Email tetap di Supabase Auth dan dapat dipulihkan melalui Tambah Karyawan.')
      await loadAccounts()
    }catch(e){setError('Gagal menghapus karyawan: '+readableError(e))}
    finally{setWorking('')}
  }
  async function setActive(row:AdminAccount){
    if(!row.profile || row.id===currentId)return
    const next=!row.profile.is_active
    if(!window.confirm(`${next?'Aktifkan':'Nonaktifkan'} akun ${row.profile.full_name}?`))return
    const client=supabase;if(!client)return
    setWorking(row.id);setError('');setSuccess('')
    try {
      const {data:response,error:apiError}=await client.functions.invoke('hrb-user-admin',{body:{action:'set_active',user_id:row.id,is_active:next}})
      if(apiError)throw new Error(await accountApiError(apiError))
      const result=response as {error?:string;message?:string}
      if(result.error)throw new Error(result.error)
      setSuccess(result.message||'Status diperbarui')
      await loadAccounts()
    }catch(err){setError(err instanceof Error?err.message:String(err))}
    finally{setWorking('')}
  }
  return <div className="page-content">
    <div className="page-title"><div><div className="eyebrow">ADMINISTRATOR PORTAL</div><h1>Manajemen Akun</h1><p>Kelola undangan akun dan status pengguna. Otorisasi diproses di server.</p></div>
      <button className="btn primary" onClick={()=>{setError('');setRepairTarget(null);setEditTarget(null);setForm({email:'',full_name:'',employee_code:'',role_code:'DRIVER_OPERATOR',site_id:'',department_id:'',station_id:''});setShowInvite(true)}}><Plus size={18}/>Tambah Karyawan</button></div>
    <div className="info-note"><ShieldCheck size={18}/><p>Hanya Administrator dapat mengakses operasi akun. Gunakan <strong>Tampilkan Arsip</strong> untuk menemukan email yang belum hilang dari Supabase Auth. Hapus Permanen hanya boleh untuk akun tanpa histori dan memerlukan backend hrb-user-delete; jika masih ada relasi database, operasi akan ditolak.</p></div>
    {error&&<div className="error" style={{marginTop:15}}><AlertCircle size={17}/>{error}</div>}
    {success&&<div className="notice-banner" style={{borderRadius:9,marginTop:15}}><Check size={16}/>{success}</div>}
    <div className="panel master-panel" style={{marginTop:18}}>
      <div className="master-toolbar"><div className="search-field"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cari akun pada halaman ini..."/></div><button className="btn outline" onClick={()=>void loadAccounts()} disabled={busy}><RefreshCw size={15}/>Muat Ulang</button><button type="button" className="btn outline" disabled={busy||!accountArchiveReady} onClick={()=>{setShowArchived(v=>!v);setQuery('')}} title={accountArchiveReady?'Tampilkan akun yang sudah diarsipkan':'Fitur arsip belum siap'}>{showArchived?'Kembali ke Akun Aktif':'Tampilkan Arsip ('+archivedIds.length+')'}</button><span className="results-count">{busy?'Memuat...':`${filtered.length} akun (hal. ${page})`}</span></div>
      {filtered.length?<div className="table-scroll"><table className="data-table"><thead><tr><th>Karyawan</th><th>Email</th><th>Role & Lingkup</th><th>Status</th><th className="right">Aksi</th></tr></thead>
        <tbody>{filtered.map(r=><tr key={r.id}><td className="primary-cell">{r.profile?.full_name||'Profil belum dibuat'}<div style={{fontSize:10,color:'#8ca1a0',marginTop:4}}>{r.profile?.employee_code||'—'}</div></td>
          <td>{r.email}</td><td>{r.roles.length?r.roles.map((x,i)=><div key={i} style={{lineHeight:1.8}}>{roleLabels[x.role_code]||x.role_code}<span style={{display:'block',fontSize:10,color:'#8ca1a0'}}>{x.role_code==='HEAD_LOGISTICS'?'Akses global · seluruh site & departemen':x.role_code==='DEPARTMENT_APPROVER'?'Atasan Site · '+(r.profile?.site_id?siteName(r.profile.site_id):'Site belum ditentukan'):x.site_id?siteName(x.site_id):x.station_id?stationName(x.station_id):r.profile?.department_id?deptName(r.profile.department_id):'Akses global'}</span></div>):'Belum ada role'}</td>
          <td><span className={'state-tag '+(!archivedSet.has(r.id)&&r.profile?.is_active?'on':'off')}><span className="state-dot"/>{archivedSet.has(r.id)?'Terarsip':r.profile?.is_active?'Aktif':'Nonaktif'}</span></td>
          <td className="right">{archivedSet.has(r.id)?<button className="small-action" style={{color:'#b43a32'}} disabled={Boolean(working)||busy} title="Hapus permanen akun arsip jika tanpa histori. Tidak menghapus bukti transaksi." onClick={()=>void deleteEmployeeAuth(r)}>Hapus Permanen</button>:!r.profile&&r.roles.length===0&&r.id!==currentId?<><button className="small-action" disabled={Boolean(working)||busy} onClick={()=>openOrphanRepair(r)}>Lengkapi Profil</button> <button className="small-action" style={{color:'#b43a32'}} disabled={Boolean(working)||busy} onClick={()=>void deleteEmployeeAuth(r)}>Hapus Permanen</button></>:!r.profile?<span style={{fontSize:11,color:'#9e6750'}}>Perlu pemeriksaan</span>:r.id!==currentId && !r.roles.some(x=>x.role_code==='APP_ADMIN')?<><button className="small-action" disabled={Boolean(working)||busy||r.roles.filter(x=>x.is_active).length!==1} title={r.roles.filter(x=>x.is_active).length!==1?'Akun dengan lebih dari satu atau tanpa role aktif memerlukan pemeriksaan':'Edit profil dan role'} onClick={()=>openAccountEdit(r)}>Edit</button> <button className="small-action" disabled={Boolean(working)} onClick={()=>void setActive(r)}>{working===r.id?'Memproses...':r.profile.is_active?'Nonaktifkan':'Aktifkan'}</button><button className="small-action" style={{color:'#b43a32',marginLeft:5}} disabled={Boolean(working)||!accountArchiveReady||busy} title={accountArchiveReady?'Arsipkan akun, histori dan email Auth tetap disimpan':'Pasang SQL arsip terlebih dahulu'} onClick={()=>void archiveEmployee(r)}>Arsipkan</button> <button className="small-action" style={{color:'#b43a32'}} disabled={Boolean(working)||busy} title="Hapus permanen termasuk Supabase Authentication; hanya untuk akun tanpa histori" onClick={()=>void deleteEmployeeAuth(r)}>Hapus Permanen</button></>:<span style={{color:'#a2b3af'}}>—</span>}</td></tr>)}</tbody></table></div>
      :<EmptyText text={busy?'Sedang memuat pengguna...':'Belum ada akun atau tidak ada yang cocok pada halaman ini.'}/>}
      <div className="master-toolbar" style={{justifyContent:'flex-end'}}><button className="btn outline" disabled={page===1||busy} onClick={()=>setPage(p=>Math.max(1,p-1))}>Sebelumnya</button><span className="results-count">Halaman {page}</span><button className="btn outline" disabled={!hasMore||busy} onClick={()=>setPage(p=>p+1)}>Berikutnya</button></div>
    </div>
    {showInvite&&<div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-label={editTarget?'Edit Akun Karyawan':repairTarget?'Lengkapi Profil Karyawan':'Tambah Karyawan'}>
      <div className="modal-header"><div><div className="eyebrow">{editTarget?'PERBARUI AKUN':repairTarget?'PERBAIKAN AKUN':'AKSES BARU'}</div><h2>{editTarget?'Edit Akun Karyawan':repairTarget?'Lengkapi Profil Karyawan':'Tambah Karyawan'}</h2></div><button className="icon-button" onClick={closeAccountForm} disabled={Boolean(working)} aria-label="Tutup"><X size={19}/></button></div>
      <form onSubmit={submitInvite}><div className="modal-body"><div className="form-grid">
        <label className="form-field"><span>Nama Lengkap *</span><input required value={form.full_name} onChange={e=>setForm(f=>({...f,full_name:e.target.value}))}/></label>
        <label className="form-field"><span>Email {editTarget||repairTarget?'(tidak dapat diubah)':'*'}</span><input type="email" required disabled={Boolean(repairTarget||editTarget)} value={form.email} onChange={e=>setForm(f=>({...f,email:e.target.value}))}/></label>
        <label className="form-field"><span>Kode Karyawan</span><input value={form.employee_code} onChange={e=>setForm(f=>({...f,employee_code:e.target.value}))}/></label>
        <label className="form-field"><span>Role / Hak Akses *</span><select value={form.role_code} onChange={e=>setForm(f=>({...f,role_code:e.target.value,station_id:'',site_id:'',department_id:['HEAD_LOGISTICS','DEPARTMENT_APPROVER'].includes(e.target.value)?'':f.department_id}))}>{Object.entries(roleLabels).filter(([key])=>key!=='APP_ADMIN').map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></label>
        {!isHeadLogistics&&<label className="form-field"><span>{isSiteApprover?'Site Pengisian / Tugas':'Site Karyawan'} {canSite?'*':''}</span><select value={form.site_id} required={canSite} onChange={e=>setForm(f=>({...f,site_id:e.target.value}))} disabled={canStation}><option value="">— Pilih Site —</option>{data.sites.filter(x=>x.is_active).map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</select></label>}
        {!isHeadLogistics&&!isSiteApprover&&<label className="form-field"><span>Departemen</span><select value={form.department_id} onChange={e=>setForm(f=>({...f,department_id:e.target.value}))}><option value="">— Pilih Departemen —</option>{data.departments.filter(x=>x.is_active).map(d=><option key={String(d.id)} value={String(d.id)}>{String(d.name)}</option>)}</select></label>}
        {isHeadLogistics&&<div className="info-note form-field wide" role="status"><ShieldCheck size={18}/><p><strong>Lingkup: Seluruh Perusahaan.</strong> Kepala Logistik memiliki akses global ke semua site dan departemen. Penetapan Site Karyawan, Departemen, dan Stasiun BBM tidak diperlukan.</p></div>}
        {isSiteApprover&&<div className="info-note form-field wide" role="status"><ShieldCheck size={18}/><p><strong>Lingkup Atasan Site.</strong> Pilih satu site pengisian sebagai lokasi kewenangan. Tidak diperlukan departemen. Administrator selanjutnya menetapkan atasan pada menu Pemetaan Atasan Site.</p></div>}
        {canStation&&<label className="form-field wide"><span>Stasiun BBM Tugas *</span><select required value={form.station_id} onChange={e=>setForm(f=>({...f,station_id:e.target.value}))}><option value="">— Pilih Stasiun —</option>{data.fuel_stations.filter(x=>x.is_active).map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</select></label>}
      </div><div className="info-note"><CircleHelp size={18}/><p>{editTarget?'Perubahan disimpan ke profil dan role akun yang sama. Email dan password tidak berubah. Jika role atau penempatan atasan berubah, pemetaan approval lama akan dinonaktifkan untuk ditinjau ulang.':repairTarget?'Akun Auth sudah ada. Form ini hanya melengkapi profil dan role pada akun yang sama, tanpa membuat email/akun baru. Pastikan data identitas benar.':'Email baru akan menerima undangan.  Email yang pernah diarsipkan dapat diaktifkan kembali untuk orang yang sama setelah konfirmasi. Gunakan nama dan kode karyawan lama; role dan lingkup dapat dipilih ulang. Atasan wajib dipetakan kembali. Password tidak disimpan oleh Administrator.'}</p></div></div>
      {error&&<div className="error" role="alert" style={{margin:'0 20px 12px'}}><AlertCircle size={16}/>{error}</div>}
      <div className="modal-footer"><button type="button" className="btn outline" disabled={Boolean(working)} onClick={closeAccountForm}>Batal</button><button type="submit" className="btn primary" disabled={Boolean(working)}>{working?'Memproses...':editTarget?'Simpan Perubahan':repairTarget?'Simpan Profil & Role':'Simpan / Daftarkan'}<ArrowRight size={17}/></button></div></form>
    </div></div>}
  </div>
}

function Roadmap({roles}:{roles:string[]}) {return <div className="page-content"><div className="page-title"><div><div className="eyebrow">ROADMAP</div><h1>Modul Tahap Berikutnya</h1><p>Modul lanjutan setelah pengajuan dan persetujuan v0.5.</p></div></div><div className="roadmap-grid">
  {[{icon:ClipboardList,title:'Pengajuan & Approval',detail:'Driver → Atasan Site Pengisian → Admin Logistik Site → Kepala Logistik.'},
    {icon:FileClock,title:'Voucher & Tanda Tangan',detail:'Voucher berlaku 24 jam, tanda tangan profil dan versi dokumen.'},
    {icon:Truck,title:'Pengisian BBM',detail:'Scan unit, batas realisasi ≤ persetujuan, pengurangan stok sekali.'},
    {icon:Warehouse,title:'Persediaan & Stock Opname',detail:'Saldo per tangki, penerimaan, koreksi disetujui, audit mutasi.'},
    {icon:Gauge,title:'Efisiensi BBM',detail:'Estimasi km/L atau L/HM dibanding standar Kepala Logistik.'},
    {icon:Users,title:'Kelola Akun & Delegasi',detail:'Membutuhkan API otorisasi server terpisah; belum aman dibuka dari frontend.'}
  ].map(i=><div className="panel roadmap-card" key={i.title}><div className="metric-icon teal"><i.icon size={23}/></div><h3>{i.title}</h3><p>{i.detail}</p><span>Fase berikutnya <ArrowRight size={14}/></span></div>)}</div><div className="info-note"><CircleHelp size={18}/><p>Role login saat ini: {roles.map(r=>roleLabels[r]||r).join(' • ')}. Modul v0.6 membutuhkan SQL terbaru dan pengujian stok sebelum digunakan untuk pengisian aktual.</p></div></div>}

function Application({session,onLogout}:{session:SessionData;onLogout:()=>Promise<void>}){
  const activeWorkspaces=workspaceOrder.filter(r=>session.roles.includes(r))
  const [workspaceRole,setWorkspaceRole]=useState<string>(()=>activeWorkspaces[0]||'UNASSIGNED')
  const [active,setActive]=useState<string>('overview')
  const [logoutBusy,setLogoutBusy]=useState(false)
  const [data,setData]=useState<DataMap>(emptyData())
  const [archiveReady,setArchiveReady]=useState(false)
  const [loading,setLoading]=useState(false)
  const [loadError,setLoadError]=useState('')
  const [mobileNav,setMobileNav]=useState(false)
  const [notice,setNotice]=useState('')
  const [notaUnlocked,setNotaUnlocked]=useState(readNotaUnlock)
  const toggleNota=useCallback(()=>{
    const next=!readNotaUnlock()
    writeNotaUnlock(next)
    setNotaUnlocked(next)
    setNotice(next?'Fitur tersembunyi Nota BBM dibuka di perangkat ini.':'Fitur Nota BBM disembunyikan lagi.')
    if(!next)setActive(a=>a.startsWith('nota-')?'overview':a)
  },[])
  const versionTap=useSecretTap(toggleNota)
  const flMode=['DRIVER_OPERATOR','FUEL_ATTENDANT'].includes(workspaceRole)
  const refresh = useCallback(async()=>{
    // Keep a non-null client reference for use inside Promise callbacks.
    const client = supabase
    if (!client) return
    setLoading(true); setLoadError('')
    try {
      const next = emptyData()
      const errors: string[] = []
      await Promise.all(tableKeys.map(async t=>{
        const rows:DataRow[]=[]
        for(let offset=0;;offset+=500){
          let q=client.from(t).select(t==='units'?safeColumns[t]+',archived_at':safeColumns[t]);
          q=t==='site_departments'?q.order('site_id').order('department_id'):q.order('id')
          let res=await q.range(offset,offset+499)
          if(t==='units'){
            if(res.error && ['42703','PGRST204'].includes(res.error.code)){
              setArchiveReady(false)
              res=await client.from(t).select(safeColumns[t]).order('id').range(offset,offset+499)
            } else if(!res.error) setArchiveReady(true)
            else setArchiveReady(false)
          }
          if(res.error){errors.push(`${names[t]}: ${res.error.message}`);break}
          const raw:unknown=res.data
          if(!Array.isArray(raw)){errors.push(`${names[t]}: respons data tidak valid`);break}
          rows.push(...raw.filter((r):r is DataRow=>r!==null&&typeof r==='object'&&!Array.isArray(r)))
          if(raw.length<500){next[t]=t==='units'?rows.filter(r=>!r.archived_at):rows;break}
        }
      }))
      setData(next)
      if (errors.length) setLoadError(errors.join(' | '))
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Gagal memuat data master.')
    } finally {
      setLoading(false)
    }
  },[])
  useEffect(()=>{void refresh()},[refresh])
  const allowedPaths=new Set(workspacePaths[workspaceRole]||['overview'])
  function navigate(p:string){
    if(!allowedPaths.has(p)||(p.startsWith('nota-')&&!notaUnlocked)){setNotice('Menu tidak tersedia pada mode kerja ini.');return}
    setActive(p);setMobileNav(false);setNotice('')
  }
  async function performLogout(){
    if(logoutBusy)return
    setLogoutBusy(true)
    try{await onLogout()}catch(e){
      setNotice('Logout gagal: '+readableError(e)+'. Periksa koneksi lalu coba lagi.')
      setLogoutBusy(false)
    }
  }
  const allItems: {heading:string; entries:{id:string;label:string;icon:typeof Database}[]}[]=[
    {heading:'WORKSPACE',entries:[{id:'overview',label:workspaceRole==='SITE_LOGISTICS_ADMIN'?'Dashboard Admin Site':workspaceRole==='HEAD_LOGISTICS'?'Dashboard Kepala Logistik':workspaceRole==='CENTRAL_LOGISTICS_ADMIN'?'Dashboard Logistik Pusat':'Dashboard Pusat',icon:Layers3}]},
    {heading:'AKUN & AKSES',entries:session.roles.includes('APP_ADMIN')?[{id:'accounts',label:'Manajemen Akun',icon:Users}]:[]},
    {heading:'PERSETUJUAN',entries:[...(session.roles.includes('APP_ADMIN')?[{id:'approval-map',label:'Pemetaan Atasan Site',icon:ShieldCheck}]:[]),...(session.roles.some(r=>signatureRoles.includes(r))?[{id:'my-signature',label:'Tanda Tangan Saya',icon:FileClock}]:[])]},
    {heading:'OPERASIONAL BBM',entries:[
       ...(session.roles.some(r=>['APP_ADMIN','CENTRAL_LOGISTICS_ADMIN','DRIVER_OPERATOR','DEPARTMENT_APPROVER','SITE_LOGISTICS_ADMIN','HEAD_LOGISTICS'].includes(r))?[{id:'fuel-requests',label:'Pengajuan & Approval',icon:ClipboardList}]:[]),
       ...(session.roles.some(r=>['FUEL_ATTENDANT','HEAD_LOGISTICS','APP_ADMIN'].includes(r))?[{id:'fuel-attendant',label:'Antrean Pengisian BBM',icon:Fuel}]:[]),
       ...(session.roles.includes('HEAD_LOGISTICS')?[{id:'fuel-opening',label:'Saldo Awal Tangki',icon:Warehouse}]:[]),
       ...(session.roles.some(r=>['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN','CENTRAL_LOGISTICS_ADMIN'].includes(r))?[{id:'fuel-inventory',label:'Monitoring Stok Solar',icon:Database}]:[]),
       ...(notaUnlocked&&session.roles.some(r=>['DRIVER_OPERATOR','FUEL_ATTENDANT'].includes(r))?[{id:'nota-bbm',label:'Beli BBM (Nota)',icon:Receipt}]:[]),
       ...(notaUnlocked&&session.roles.some(r=>['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN','CENTRAL_LOGISTICS_ADMIN'].includes(r))?[{id:'nota-admin',label:'Nota BBM & Peta',icon:MapIcon}]:[])
     ]},
    {heading:'MASTER DATA',entries:[{id:'sites',label:'Site Operasional',icon:MapPin},{id:'departments',label:'Departemen',icon:Building2},{id:'site_departments',label:'Relasi Site & Dept',icon:SlidersHorizontal},{id:'fuel_stations',label:'Stasiun BBM',icon:Fuel},{id:'fuel_tanks',label:'Tangki Solar',icon:Database},{id:'units',label:'Kendaraan & Mesin',icon:CarFront}]},
    {heading:'PENGEMBANGAN',entries:[{id:'roadmap',label:'Modul Berikutnya',icon:ClipboardList}]}
  ]
  const items=allItems
    .map(g=>({...g,entries:g.entries.filter(entry=>allowedPaths.has(entry.id))}))
    .filter(g=>g.entries.length>0)
  const mobileShortcuts=(mobileShortcutOrder[workspaceRole]||[])
    .filter(id=>allowedPaths.has(id))
    .slice(0,2)
    .map(id=>items.flatMap(group=>group.entries).find(entry=>entry.id===id))
    .filter((entry):entry is {id:string;label:string;icon:typeof Database}=>Boolean(entry))
  const workspaceHomeLabel=workspaceRole==='APP_ADMIN'?'Dashboard Administrator':
    workspaceRole==='HEAD_LOGISTICS'?'Dashboard Kepala Logistik':
    workspaceRole==='SITE_LOGISTICS_ADMIN'?'Dashboard Admin Site':
    workspaceRole==='DRIVER_OPERATOR'?'Beranda Driver / Operator':
    workspaceRole==='DEPARTMENT_APPROVER'?'Beranda Atasan Site':
    workspaceRole==='FUEL_ATTENDANT'?'Beranda Petugas Pengisian':
    workspaceRole==='CENTRAL_LOGISTICS_ADMIN'?'Beranda Logistik Pusat':'Beranda'
  const appVersion='HRB FUEL v0.8.1 · TEMA NAVY KORPORAT'
  return <div className={'app-shell'+(flMode?' fl-mode':'')}>
    {mobileNav&&<div className="sidebar-shade" onClick={()=>setMobileNav(false)}/>}
    <aside className={'sidebar '+(mobileNav?'show':'')}><div className="sidebar-brand"><Brand light/><button className="sidebar-close" onClick={()=>setMobileNav(false)}><X size={18}/></button></div>
      <div className="sidebar-workspace"><span className="workspace-dot"/><div><strong>HRB FUEL</strong><small>{roleLabels[workspaceRole]||'Role belum ditetapkan'}</small></div></div>
      {activeWorkspaces.length>1&&<div className="role-workspace-switch">
       <label htmlFor="hrb-workspace-role">Pilih mode kerja</label>
       <select id="hrb-workspace-role" aria-label="Pilih mode kerja aktif" value={workspaceRole}
        onChange={e=>{if(!activeWorkspaces.includes(e.target.value as typeof activeWorkspaces[number]))return;
          setWorkspaceRole(e.target.value);setActive('overview');setNotice('');setMobileNav(false)}}>
        {activeWorkspaces.map(role=><option key={role} value={role}>{roleLabels[role]||role}</option>)}
       </select>
      </div>}
      <nav className="sidebar-nav">{items.map(group=><div className="nav-section" key={group.heading}><div className="nav-heading">{group.heading}</div>{group.entries.map(e=><button key={e.id} className={'nav-link '+(active===e.id?'active':'')} onClick={()=>navigate(e.id)}><e.icon size={18}/><span>{e.label}</span>{active===e.id&&<ChevronRight size={15}/>}</button>)}</div>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-help"><ShieldCheck size={19}/><div><strong>Protected Workspace</strong><small>Supabase Authentication + RLS</small></div></div><InstallButton/><div className="sidebar-version" onClick={versionTap} role="presentation">{appVersion}</div></div>
    </aside>
    <div className="main-layout"><header className="topbar"><div className="topbar-left"><button className="hamburger icon-button" onClick={()=>setMobileNav(true)} aria-label="Buka menu"><Menu size={20}/></button><span className="breadcrumb-start">Workspace</span><ChevronRight size={15}/><strong>{active==='overview'?workspaceHomeLabel:active==='roadmap'?'Pengembangan':active==='accounts'?'Manajemen Akun':active==='approval-map'?'Pemetaan Atasan Site':active==='my-signature'?'Tanda Tangan Saya':active==='fuel-requests'?'Pengajuan & Approval':active==='fuel-attendant'?'Antrean Pengisian BBM':active==='fuel-opening'?'Saldo Awal Tangki':active==='fuel-inventory'?'Manajemen Stok Solar':active==='nota-bbm'?'Beli BBM (Nota)':active==='nota-admin'?'Nota BBM & Peta':names[active as TableKey]}</strong></div><div className="topbar-actions">
      <button onClick={()=>void refresh()} className="icon-button" aria-label="Muat ulang data" title="Refresh" disabled={loading}><RefreshCw size={18} className={loading?'spin':''}/></button>
      <button onClick={()=>setNotice(notice?'':'Notifikasi transaksi akan tersedia pada fase berikutnya.')} className="icon-button" aria-label="Notifikasi"><Bell size={19}/></button>
      <div className="topbar-divider"/><div className="user-avatar">{textValue(session.profile||{},'full_name').slice(0,1)||'A'}</div><div className="user-desc"><strong>{textValue(session.profile||{},'full_name')||'Pengguna'}</strong><small>{roleLabels[session.roles[0]]||'User'}</small></div>
      <button className="icon-button logout" title="Keluar akun" aria-label="Keluar akun" disabled={logoutBusy}
       onClick={()=>void performLogout()}><LogOut size={19}/></button>
    </div></header>
    {notice&&<div className="notice-banner"><Bell size={16}/>{notice}<button onClick={()=>setNotice('')}><X size={15}/></button></div>}
    {!allowedPaths.has(active)?<RoleHome role={workspaceRole} fullName={textValue(session.profile||{},'full_name')} onNavigate={navigate}/>
      : active==='overview'?workspaceRole==='APP_ADMIN'
        ?<Dashboard data={data} roles={[workspaceRole]} onNavigate={navigate} error={loadError}/>
        :flMode?<FuelMobileHome role={workspaceRole} fullName={textValue(session.profile||{},'full_name')} notaUnlocked={notaUnlocked} version={appVersion} onNavigate={navigate} onVersionTap={versionTap}/>
        :<RoleHome role={workspaceRole} fullName={textValue(session.profile||{},'full_name')} onNavigate={navigate}/>
      : active==='nota-bbm'&&notaUnlocked&&['DRIVER_OPERATOR','FUEL_ATTENDANT'].includes(workspaceRole)?<NotaBbmPage data={data} userId={session.user.id}/>
      : active==='nota-admin'&&notaUnlocked&&['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN','CENTRAL_LOGISTICS_ADMIN'].includes(workspaceRole)?<NotaAdminPage data={data}/>
      : active==='roadmap'?<Roadmap roles={session.roles}/> : active==='accounts' && workspaceRole==='APP_ADMIN'?<AccountsPage data={data} currentId={session.user.id}/> : active==='approval-map' && workspaceRole==='APP_ADMIN'?<ApprovalAssignmentPage data={data}/> : active==='my-signature' && signatureRoles.includes(workspaceRole)?<SignaturePage key={session.user.id} userId={session.user.id}/> : active==='fuel-requests'?<FuelRequestPage data={data} roles={[workspaceRole]} userId={session.user.id}/> : active==='fuel-attendant' && ['FUEL_ATTENDANT','HEAD_LOGISTICS','APP_ADMIN'].includes(workspaceRole)?<FuelAttendantPage roles={[workspaceRole]}/> : active==='fuel-opening' && workspaceRole==='HEAD_LOGISTICS'?<FuelStockOpeningPage/> : active==='fuel-inventory' && ['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN','CENTRAL_LOGISTICS_ADMIN'].includes(workspaceRole)?<FuelInventoryPage onOpenStockOpening={()=>navigate('fuel-opening')} canOpenStockOpening={workspaceRole==='HEAD_LOGISTICS'}/> : allowedPaths.has(active)&&tableKeys.includes(active as TableKey)
        ?<MasterPage key={active} table={active as TableKey} data={data} roles={[workspaceRole]} onReload={refresh} loadError={loadError} loading={loading} archiveReady={archiveReady}/>
        :<RoleHome role={workspaceRole} fullName={textValue(session.profile||{},'full_name')} onNavigate={navigate}/>}
    <nav className="v06-mobile-bottom-nav role-mobile-nav" aria-label="Navigasi cepat berdasarkan role">
      <button type="button" className={active==='overview'?'active':''} onClick={()=>navigate('overview')}><Layers3 size={20}/>Beranda</button>
      {mobileShortcuts.map(entry=><button type="button" key={entry.id} className={active===entry.id?'active':''}
        onClick={()=>navigate(entry.id)}><entry.icon size={20}/>{entry.label==='Pengajuan & Approval'?'Pengajuan':entry.label==='Antrean Pengisian BBM'?'Pengisian':entry.label==='Manajemen Stok Solar'?'Stok':entry.label==='Manajemen Akun'?'Akun':entry.label==='Pemetaan Atasan Site'?'Approval':entry.label==='Tanda Tangan Saya'?'TTD':entry.label==='Beli BBM (Nota)'?'Nota':entry.label}</button>)}
      <button type="button" onClick={()=>setMobileNav(true)} aria-label="Buka menu lainnya"><Menu size={20}/>Menu</button>
      <button type="button" className="mobile-logout-action" disabled={logoutBusy} onClick={()=>void performLogout()} aria-label="Logout dari HRB FUEL"><LogOut size={20}/>Logout</button>
    </nav>
    <footer className="footer"><span>© 2026 PT Hutan Rindang Banua</span><span>{loading?'Memuat data...':'Connected environment'} <span className="online-dot"/></span></footer>
    </div>
  </div>
}

export default function App(){
  const [user,setUser]=useState<User|null>(null)
  const [checking,setChecking]=useState(true)
  const [sessionData,setSessionData]=useState<SessionData|null>(null)
  const [sessionError,setSessionError]=useState('')
  const [passwordFlow,setPasswordFlow]=useState<PasswordFlow>(passwordFlowFromUrl)
  const [authLinkError]=useState(emailLinkError)
  useEffect(()=>{
    if(!supabase){setChecking(false);return}
    let live=true
    supabase.auth.getUser().then(({data})=>{if(live){setUser(data.user);setChecking(false)}}).catch(()=>{if(live)setChecking(false)})
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      if(live){
        if (event === 'PASSWORD_RECOVERY') setPasswordFlow('recovery')
        setUser(session?.user||null);setChecking(false)
      }
    })
    return()=>{live=false;subscription.unsubscribe()}
  },[])
  useEffect(()=>{
    if(!supabase||!user){setSessionData(null);setSessionError('');return}
    let live=true
    const client=supabase
    async function verify(){
      const [p,r]=await Promise.all([
        client.from('profiles').select('id,full_name,is_active,site_id,department_id').eq('id',user!.id).maybeSingle(),
        client.from('user_roles').select('role_code,is_active,site_id,station_id').eq('user_id',user!.id).eq('is_active',true)
      ])
      if(!live)return
      if(p.error||r.error){setSessionError((p.error?.message||r.error?.message)||'Tidak dapat memverifikasi akun.');setSessionData(null);return}
      if(!p.data?.is_active || !r.data?.length){setSessionError('Akun belum aktif atau belum memiliki role yang diizinkan. Hubungi Administrator.');setSessionData(null);return}
      setSessionError('');setSessionData({user:user!,profile:p.data,roles:(r.data||[]).map(x=>x.role_code)})
    }
    void verify()
    return()=>{live=false}
  },[user])
  async function login(e:string,p:string){
    if(!supabase)return 'Koneksi Supabase belum disiapkan.'
    const {error}=await supabase.auth.signInWithPassword({email:e,password:p})
    if(!error){setPasswordFlow('none');window.history.replaceState({},document.title,window.location.pathname)}
    return error?.message||null
  }
  async function resetPassword(email: string) {
    if (!supabase) return 'Koneksi Supabase belum disiapkan.'
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: 'https://hrb-fuel.pages.dev/?auth=recovery'
    })
    return error?.message || null
  }
  async function logout(){
    if(!supabase)throw new Error('Koneksi Supabase tidak tersedia')
    const {error}=await supabase.auth.signOut()
    if(error)throw error
    setUser(null);setSessionData(null)
  }
  if(!configured)return <SetupScreen/>
  if(checking || (user && !sessionData && !sessionError))return <div className="boot"><Brand/><div className="boot-spinner"/><p>Memverifikasi sesi pengguna...</p></div>
  if(!user)return <Login onLogin={login} onReset={resetPassword} initialMessage={authLinkError}/>
  if(passwordFlow !== 'none')return <PasswordSetup mode={passwordFlow} onDone={()=>setPasswordFlow('none')}/>
  if(sessionError)return <div className="setup-screen"><div className="setup-card"><Brand/><div className="setup-divider"/><AlertCircle size={35} color="#ce6847"/><h1>Akses belum tersedia</h1><p>{sessionError}</p><p className="hint">Pastikan Administrator telah membuat profil, memberikan role aktif, dan kebijakan RLS telah diuji.</p><button className="btn primary" onClick={()=>void logout()}>Keluar akun <LogOut size={16}/></button></div></div>
  return sessionData?<Application session={sessionData} onLogout={logout}/>:null
}
