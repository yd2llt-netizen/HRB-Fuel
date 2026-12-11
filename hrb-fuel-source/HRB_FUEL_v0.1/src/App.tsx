import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ApprovalAssignmentPage, SignaturePage, signatureRoles } from './ApprovalTools'
import { FuelRequestPage } from './FuelRequests'
import { FuelAttendantPage, FuelStockOpeningPage } from './FuelAttendant'
import { FuelInventoryPage } from './FuelInventory'
import { RoleHome, workspaceOrder, workspacePaths, mobileShortcutOrder } from './RoleWorkspace'
import { ImportDialog, QrDialog, GpsCapture } from './MasterTools'
import { NotaAdminPage, NotaBbmPage, readNotaUnlock, useSecretTap, writeNotaUnlock, type NotaPurchase } from './NotaBbm'
import { FuelFront } from './FuelFront'
import { AccountsAdmin } from './AccountsAdmin'
import { TankStationPage } from './TankStationPage'
import { SimpleShell, skipFrontOnce, cancelSkipFront, type Fab, type NavItem } from './SimpleShell'
import { DriverHome, GoSheet, useDriverFeed } from './DriverApp'
import { Pager } from './Pager'
import { ActiveTripBar, EndTripSheet, FuelSheet, GoTripSheet, NotaDetail, NotaTab, TripDetail, TripHome, TripsTab, showTripNotice, useTripReminder, useTrips, type Trip } from './TripApp'
import { ThemeToggle, useShell } from './theme'
import { forgetAccount, listAccounts, refreshToken, rememberAccount, switchAccount } from './accounts'
import { TankMonitor } from './TankMonitor'
import { RequestInbox } from './RequestInbox'
import { Booting } from './Boot'
import { GuidePage } from './Guide'
import { InstallButton, VersionUpdateNotice } from './pwa'
import { importable } from './masterImport'
import type { User } from '@supabase/supabase-js'
import {
  AlertCircle, ArrowRight, ArrowUpRight, Bell, BookOpen, Building2, CarFront, Check,
  ChevronRight, CircleHelp, ClipboardCheck, ClipboardList, Database, FileClock, Fuel,
  Gauge, House, Layers3, LockKeyhole, LogOut, Map as MapIcon, MapPin, Menu, Plus, Receipt, RefreshCw, Route as RouteIcon, Search,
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
    <img className="brand-logo" src="/hrb-logo.png" alt="PT Hutan Rindang Banua" width={44} height={44}/>
    <div><div className="brand-title">HRB <span>FAST</span></div><div className="brand-subtitle">Fuel Administration &amp; Stock Tracking</div></div>
  </div>
}

function SetupScreen() {
  return <div className="setup-screen"><div className="setup-card">
    <Brand /><div className="setup-divider"/><div className="setup-icon"><Settings2 size={26}/></div>
    <h1>Hubungkan project Supabase</h1>
    <p>Aplikasi React sudah disiapkan. Agar login dan data Master HRB FAST aktif, isi konfigurasi pada file <code>.env.local</code> di komputer Anda.</p>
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
    <h1>{mode === 'invite' ? 'Aktivasi akun HRB FAST' : 'Buat password baru'}</h1>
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

function Login({ onLogin, onReset, initialMessage = '', title = 'HRB FAST', subtitle = 'Fuel Administration & Stock Tracking', onBack, showSaved }: { onLogin: (e: string, p: string) => Promise<string | null>; onReset: (email: string) => Promise<string | null>; initialMessage?: string; title?: string; subtitle?: string; onBack?: () => void; showSaved?: boolean }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(initialMessage)
  const [resetPending, setResetPending] = useState(false)
  const [info, setInfo] = useState('')
  useShell('classic')
  const [saved, setSaved] = useState(() => showSaved ? listAccounts() : [])
  const [pickBusy, setPickBusy] = useState('')
  async function pick(id: string) {
    setError(''); setPickBusy(id)
    skipFrontOnce()
    const e = await switchAccount(id)
    if (e) { cancelSkipFront(); setError(e); setSaved(listAccounts()) }
    setPickBusy('')
  }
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
  return <div className="fast-login">
    <div className="fast-corner"><ThemeToggle/></div>
    <div className="fast-login-card">
      <img src="/hrb-logo.png" alt="PT Hutan Rindang Banua" className="fast-login-logo" width={76} height={76}/>
      <div className="fast-brand">
        <span className="fast-brand-co">PT Hutan Rindang Banua</span>
        <b className="fast-brand-app">HRB FAST</b>
        <span className="fast-brand-full"><em>F</em>uel <em>A</em>dministration &amp; <em>S</em>tock <em>T</em>racking</span>
        <p className="fast-brand-desc">Aplikasi resmi perusahaan untuk mengajukan, menyetujui, dan mencatat pengisian solar dari tangki site, serta perjalanan dan nota BBM unit — dari driver hingga Kepala Logistik.</p>
      </div>
      <h1>{title}</h1>
      <p className="fast-login-sub">{subtitle}</p>
      {saved.length>0&&<div className="saved-acc"><ul>{saved.map(a=><li key={a.id}><button type="button" onClick={()=>void pick(a.id)} disabled={Boolean(pickBusy)}><span className="ss-av">{(a.name||a.email).slice(0,1).toUpperCase()}</span><span><b>{a.name||a.email}</b><small>{a.role}</small></span></button></li>)}</ul><div className="saved-or"><span>atau</span></div></div>}
      <form onSubmit={submit} className="login-form">
        <label>Email<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="nama@perusahaan.com"/></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="Password"/></label>
        {error && <div className="error"><AlertCircle size={16}/>{error}</div>}
        {info && <p className="hint" role="status">{info}</p>}
        <button type="submit" className="btn primary login-submit" disabled={pending}>{pending?'Memverifikasi...':'Masuk'}</button>
        <button type="button" className="fast-link" onClick={()=>void resetPassword()} disabled={resetPending}>{resetPending?'Mengirim...':'Lupa password?'}</button>
        {onBack&&<button type="button" className="fast-link" onClick={onBack}>Kembali</button>}
      </form>
    </div>
    <div className="fast-login-foot">© 2026 PT Hutan Rindang Banua<br/>Dibuat oleh Ramario, Vincent · 2026</div>
  </div>
}

type SessionData = {user: User; profile: DataRow | null; roles: string[]}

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
  const qrAllowed = table==='units' && roles.some(r=>['APP_ADMIN','CENTRAL_LOGISTICS_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN'].includes(r))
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
    if(!window.confirm('Hapus kendaraan '+String(row.unit_code)+'? Jika belum pernah dipakai transaksi, unit dihapus permanen. Jika sudah punya riwayat, unit diarsipkan (QR tidak berlaku).'))return
    setArchiveBusy(String(row.id));setArchiveError('');setArchiveMessage('')
    try{
      const {data:res,error}=await client.rpc('hrb_v10_delete_unit',{p_unit:String(row.id)})
      if(error)throw error
      setArchiveMessage(res==='DELETED'?'Kendaraan dihapus permanen.':'Kendaraan punya riwayat transaksi, jadi diarsipkan.')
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


function Roadmap({roles}:{roles:string[]}) {return <div className="page-content"><div className="page-title"><div><div className="eyebrow">ROADMAP</div><h1>Modul Tahap Berikutnya</h1><p>Rencana pengembangan berikutnya.</p></div></div><div className="roadmap-grid">
  {[{icon:ClipboardList,title:'Pengajuan & Approval',detail:'Driver → Atasan Site Pengisian → Admin Logistik Site → Kepala Logistik.'},
    {icon:FileClock,title:'Voucher & Tanda Tangan',detail:'Voucher berlaku 24 jam, tanda tangan profil dan versi dokumen.'},
    {icon:Truck,title:'Pengisian BBM',detail:'Scan unit, batas realisasi ≤ persetujuan, pengurangan stok sekali.'},
    {icon:Warehouse,title:'Persediaan & Stock Opname',detail:'Saldo per tangki, penerimaan, koreksi disetujui, audit mutasi.'},
    {icon:Gauge,title:'Efisiensi BBM',detail:'Estimasi km/L atau L/HM dibanding standar Kepala Logistik.'},
    {icon:Users,title:'Kelola Akun & Delegasi',detail:'Membutuhkan API otorisasi server terpisah; belum aman dibuka dari frontend.'}
  ].map(i=><div className="panel roadmap-card" key={i.title}><div className="metric-icon teal"><i.icon size={23}/></div><h3>{i.title}</h3><p>{i.detail}</p><span>Fase berikutnya <ArrowRight size={14}/></span></div>)}</div><div className="info-note"><CircleHelp size={18}/><p>Role login saat ini: {roles.map(r=>roleLabels[r]||r).join(' • ')}. Modul v0.6 membutuhkan SQL terbaru dan pengujian stok sebelum digunakan untuk pengisian aktual.</p></div></div>}

const appVersion='HRB FAST v0.15.4'

function Application({session,onLogout}:{session:SessionData;onLogout:()=>Promise<void>}){
  const isSuper=session.roles.includes('APP_ADMIN')
  const activeWorkspaces=workspaceOrder.filter(r=>r!=='CENTRAL_LOGISTICS_ADMIN'&&(isSuper
    ?['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN','DEPARTMENT_APPROVER','DRIVER_OPERATOR'].includes(r)
    :session.roles.includes(r)&&!(r==='FUEL_ATTENDANT'&&session.roles.includes('SITE_LOGISTICS_ADMIN'))))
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
  const flMode=['DRIVER_OPERATOR','FUEL_ATTENDANT','SITE_LOGISTICS_ADMIN'].includes(workspaceRole)
  const [newRequest,setNewRequest]=useState(0)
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
  function navigate(p:string,opts?:{newRequest?:boolean}){
    if(!allowedPaths.has(p)||(p==='nota-bbm'&&!notaUnlocked)){setNotice('Menu tidak tersedia pada mode kerja ini.');return}
    if(opts?.newRequest)setNewRequest(n=>n+1)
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
    {heading:'PERSETUJUAN',entries:[...(workspaceRole==='HEAD_LOGISTICS'?[{id:'fuel-requests',label:'Persetujuan Pengajuan',icon:ClipboardCheck}]:[]),...(session.roles.includes('APP_ADMIN')?[{id:'approval-map',label:'Pemetaan Atasan Site',icon:ShieldCheck}]:[]),...(session.roles.some(r=>signatureRoles.includes(r))?[{id:'my-signature',label:'Tanda Tangan Saya',icon:FileClock}]:[])]},
    {heading:'OPERASIONAL BBM',entries:[
       ...(workspaceRole!=='HEAD_LOGISTICS'&&session.roles.some(r=>['APP_ADMIN','CENTRAL_LOGISTICS_ADMIN','DRIVER_OPERATOR','DEPARTMENT_APPROVER','SITE_LOGISTICS_ADMIN','HEAD_LOGISTICS'].includes(r))?[{id:'fuel-requests',label:'Pengajuan & Approval',icon:ClipboardList}]:[]),
       ...(session.roles.some(r=>['FUEL_ATTENDANT','SITE_LOGISTICS_ADMIN','HEAD_LOGISTICS','APP_ADMIN'].includes(r))?[{id:'fuel-attendant',label:'Antrean Pengisian BBM',icon:Fuel}]:[]),
       ...(session.roles.includes('HEAD_LOGISTICS')?[{id:'fuel-opening',label:'Saldo Awal Tangki',icon:Warehouse}]:[]),
       ...(session.roles.some(r=>['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN'].includes(r))?[{id:'tank-monitor',label:'Monitoring Tangki',icon:Gauge},{id:'fuel-inventory',label:'Stok & Mutasi',icon:Database}]:[]),
       ...(notaUnlocked&&session.roles.some(r=>['DRIVER_OPERATOR','FUEL_ATTENDANT'].includes(r))?[{id:'nota-bbm',label:'Beli BBM (Nota)',icon:Receipt}]:[]),
       ...(session.roles.some(r=>['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN'].includes(r))?[{id:'nota-admin',label:'Peta BBM',icon:MapIcon}]:[])
     ]},
    {heading:'MASTER DATA',entries:[{id:'sites',label:'Site Operasional',icon:MapPin},{id:'departments',label:'Departemen',icon:Building2},{id:'site_departments',label:'Relasi Site & Dept',icon:SlidersHorizontal},{id:'tank-station',label:'Tangki & Stasiun BBM',icon:Fuel},{id:'units',label:'Kendaraan & Mesin',icon:CarFront}]},
    {heading:'PENGEMBANGAN',entries:[{id:'roadmap',label:'Modul Berikutnya',icon:ClipboardList}]},
    {heading:'BANTUAN',entries:[{id:'guide',label:'Panduan',icon:BookOpen}]}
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
  const isSimple=workspaceRole==='DRIVER_OPERATOR'||workspaceRole==='DEPARTMENT_APPROVER'
  const driverOn=workspaceRole==='DRIVER_OPERATOR'
  const feed=useDriverFeed(driverOn)
  const tr=useTrips(driverOn)
  useTripReminder(driverOn?tr.active:null)
  const [toast,setToast]=useState<{id:number;text:string}|null>(null)
  const [endTrip,setEndTrip]=useState<Trip|null>(null),[addFuel,setAddFuel]=useState(false)
  const [tripView,setTripView]=useState<string|null>(null),[notaView,setNotaView]=useState<NotaPurchase|null>(null)
  useShell(isSimple?'fl':'classic')
  if(isSimple){
    const nm=textValue(session.profile||{},'full_name')
    const say=(text:string)=>setToast({id:Date.now(),text})
    const fuelSheet=(close:()=>void)=>tr.active?<FuelSheet trip={tr.active} userId={session.user.id} who={nm} onClose={close} onDone={()=>{close();void tr.reload();say('Nota tersimpan')}}/>:null
    const nav:NavItem[]=driverOn?[
      {id:'home',label:'Beranda',icon:House,pager:true,node:api=><Pager pages={[
        <TripHome key="t" name={nm} trips={tr.trips} notas={tr.notas} active={tr.active} err={tr.err} ready={tr.ready} onEnd={()=>tr.active&&setEndTrip(tr.active)} onAddFuel={()=>setAddFuel(true)} onTab={api.goTab} onOpenNota={setNotaView}/>,
        <DriverHome key="k" name={nm} rows={feed.rows} open={feed.open} onHistory={()=>api.goTab('nota')}/>]}/>},
      {id:'nota',label:'Nota',icon:Receipt,pager:true,node:<Pager pages={[
        <NotaTab key="n" notas={tr.notas} err={tr.err} onOpen={setNotaView}/>,
        <div key="p" className="fl2-page"><div className="d-sec" style={{marginBottom:10}}><h3>Pengajuan tangki</h3></div><FuelRequestPage data={data} roles={['DRIVER_OPERATOR']} userId={session.user.id} listOnly/></div>]}/>},
      {id:'trip',label:'Perjalanan',icon:RouteIcon,node:<TripsTab trips={tr.trips} err={tr.err} onOpen={t=>setTripView(t.id)}/>}
    ]:[
      {id:'apr',label:'Persetujuan',icon:ClipboardCheck,node:<div className="fl2-page"><FuelRequestPage data={data} roles={['DEPARTMENT_APPROVER']} userId={session.user.id} listOnly/></div>},
      {id:'sig',label:'Tanda Tangan',icon:FileClock,node:<div className="fl2-page"><SignaturePage key={session.user.id} userId={session.user.id}/></div>}
    ]
    const fab:Fab|undefined=driverOn?{icon:Plus,label:m=>m==='tank'?'Ajukan':tr.active?'Isi BBM':'GO',sheet:(m,close)=>m==='tank'
      ?<GoSheet data={data} onClose={close} onDone={()=>{close();void feed.reload();say('Pengajuan terkirim')}}/>
      :tr.active?fuelSheet(close)
      :<GoTripSheet data={data} userId={session.user.id} who={nm} trips={tr.trips} onClose={close} onDone={(t,warn)=>{close();void tr.reload();void showTripNotice(t.unit_label.split(' · ')[0],t.destination,t.started_at);say(warn||'Perjalanan dimulai · pengingat aktif')}}/>}:undefined
    const tv=tripView?tr.trips.find(t=>t.id===tripView):undefined
    return <SimpleShell name={nm} roleText={roleLabels[workspaceRole]||workspaceRole} currentId={session.user.id}
      version={appVersion} nav={nav} fab={fab} toast={toast}
      banner={driverOn&&tr.active?<ActiveTripBar trip={tr.active} onEnd={()=>setEndTrip(tr.active)}/>:undefined}
      overlay={driverOn?<>
        {tv&&<TripDetail trip={tv} notas={tr.notas} onClose={()=>setTripView(null)} onEnd={t=>setEndTrip(t)} onOpenNota={setNotaView}/>}
        {notaView&&<NotaDetail nota={notaView} onClose={()=>setNotaView(null)}/>}
        {addFuel&&fuelSheet(()=>setAddFuel(false))}
        {endTrip&&<EndTripSheet trip={tr.trips.find(t=>t.id===endTrip.id)||endTrip} userId={session.user.id} who={nm} onClose={()=>setEndTrip(null)} onClosed={()=>{void tr.reload()}} onDone={()=>{setEndTrip(null);void tr.reload();say('Perjalanan selesai')}}/>}
      </>:undefined}
      modes={activeWorkspaces.map(r=>({id:r,label:roleLabels[r]||r}))} mode={workspaceRole} onMode={r=>{setWorkspaceRole(r);setActive('overview')}}
      loading={loading||feed.loading} notice={notice} onRefresh={()=>{void refresh();void feed.reload();void tr.reload()}}
      onLogout={performLogout} onVersionTap={versionTap}/>
  }
  return <div className={'app-shell'+(flMode?' fl-mode':'')}>
    {mobileNav&&<div className="sidebar-shade" onClick={()=>setMobileNav(false)}/>}
    <aside className={'sidebar '+(mobileNav?'show':'')}><div className="sidebar-brand"><Brand light/><button className="sidebar-close" onClick={()=>setMobileNav(false)}><X size={18}/></button></div>
      <div className="sidebar-workspace"><span className="workspace-dot"/><div><small>Mode kerja</small><strong>{roleLabels[workspaceRole]||'Role belum ditetapkan'}</strong></div></div>
      {activeWorkspaces.length>1&&<div className="role-workspace-switch">
       <label htmlFor="hrb-workspace-role">Pilih mode kerja</label>
       <select id="hrb-workspace-role" aria-label="Pilih mode kerja aktif" value={workspaceRole}
        onChange={e=>{if(!activeWorkspaces.includes(e.target.value as typeof activeWorkspaces[number]))return;
          setWorkspaceRole(e.target.value);setActive('overview');setNotice('');setMobileNav(false)}}>
        {activeWorkspaces.map(role=><option key={role} value={role}>{roleLabels[role]||role}</option>)}
       </select>
      </div>}
      <nav className="sidebar-nav">{items.map(group=><div className="nav-section" key={group.heading}><div className="nav-heading">{group.heading}</div>{group.entries.map(e=><button key={e.id} className={'nav-link '+(active===e.id?'active':'')} onClick={()=>navigate(e.id)}><e.icon size={18}/><span>{e.label}</span>{active===e.id&&<ChevronRight size={15}/>}</button>)}</div>)}</nav>
      <div className="sidebar-bottom"><InstallButton/><div className="sidebar-version" onClick={versionTap} role="presentation">{appVersion}</div><div className="sidebar-credit">Ramario, Vincent · 2026</div></div>
    </aside>
    <div className="main-layout"><header className="topbar"><div className="topbar-left"><button className="hamburger icon-button" onClick={()=>setMobileNav(true)} aria-label="Buka menu"><Menu size={20}/></button><span className="breadcrumb-start">Workspace</span><ChevronRight size={15}/><strong>{active==='overview'?workspaceHomeLabel:active==='guide'?'Panduan':active==='roadmap'?'Pengembangan':active==='accounts'?'Manajemen Akun':active==='approval-map'?'Pemetaan Atasan Site':active==='my-signature'?'Tanda Tangan Saya':active==='fuel-requests'?'Pengajuan & Approval':active==='fuel-attendant'?'Antrean Pengisian BBM':active==='fuel-opening'?'Saldo Awal Tangki':active==='fuel-inventory'?'Manajemen Stok Solar':active==='nota-bbm'?'Beli BBM (Nota)':active==='nota-admin'?'Peta BBM':active==='tank-monitor'?'Monitoring Tangki':names[active as TableKey]}</strong></div><div className="topbar-actions">
      <button onClick={()=>void refresh()} className="icon-button" aria-label="Muat ulang data" title="Refresh" disabled={loading}><RefreshCw size={18} className={loading?'spin':''}/></button>
      <button onClick={()=>setNotice(notice?'':'Notifikasi transaksi akan tersedia pada fase berikutnya.')} className="icon-button" aria-label="Notifikasi"><Bell size={19}/></button>
      <ThemeToggle/><div className="topbar-divider"/><div className="user-avatar">{textValue(session.profile||{},'full_name').slice(0,1)||'A'}</div><div className="user-desc"><strong>{textValue(session.profile||{},'full_name')||'Pengguna'}</strong><small>{roleLabels[session.roles[0]]||'User'}</small></div>
      <button className="icon-button logout" title="Keluar akun" aria-label="Keluar akun" disabled={logoutBusy}
       onClick={()=>void performLogout()}><LogOut size={19}/></button>
    </div></header>
    <VersionUpdateNotice/>
    {notice&&<div className="notice-banner"><Bell size={16}/>{notice}<button onClick={()=>setNotice('')}><X size={15}/></button></div>}
    {!allowedPaths.has(active)?<RoleHome role={workspaceRole} fullName={textValue(session.profile||{},'full_name')} onNavigate={navigate}/>
      : active==='overview'?['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN'].includes(workspaceRole)
        ?<TankMonitor top={<RequestInbox role={workspaceRole} focus={workspaceRole==='HEAD_LOGISTICS'} onOpen={()=>navigate('fuel-requests')}/>} canImport onNavigate={navigate} canRegister={workspaceRole==='APP_ADMIN'||workspaceRole==='HEAD_LOGISTICS'} isSuper={workspaceRole==='APP_ADMIN'}/>
        :<RoleHome role={workspaceRole} fullName={textValue(session.profile||{},'full_name')} onNavigate={navigate}/>
      : active==='guide'?<GuidePage role={workspaceRole}/>
      : active==='tank-station'&&['APP_ADMIN','HEAD_LOGISTICS'].includes(workspaceRole)?<TankStationPage data={data} onReload={refresh} isSuper={workspaceRole==='APP_ADMIN'}/>
      : active==='nota-bbm'&&notaUnlocked&&['DRIVER_OPERATOR','FUEL_ATTENDANT'].includes(workspaceRole)?<NotaBbmPage data={data} userId={session.user.id}/>
      : active==='tank-monitor'&&['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN'].includes(workspaceRole)?<TankMonitor canImport onNavigate={navigate} canRegister={workspaceRole==='APP_ADMIN'||workspaceRole==='HEAD_LOGISTICS'} isSuper={workspaceRole==='APP_ADMIN'}/>
      : active==='nota-admin'&&['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN'].includes(workspaceRole)?<NotaAdminPage data={data}/>
      : active==='roadmap'?<Roadmap roles={session.roles}/> : active==='accounts' && workspaceRole==='APP_ADMIN'?<AccountsAdmin data={data} currentId={session.user.id}/> : active==='approval-map' && workspaceRole==='APP_ADMIN'?<ApprovalAssignmentPage data={data}/> : active==='my-signature' && signatureRoles.includes(workspaceRole)?<SignaturePage key={session.user.id} userId={session.user.id}/> : active==='fuel-requests'?<FuelRequestPage data={data} roles={[workspaceRole]} userId={session.user.id} focusNew={newRequest}/> : active==='fuel-attendant' && ['FUEL_ATTENDANT','SITE_LOGISTICS_ADMIN','HEAD_LOGISTICS','APP_ADMIN'].includes(workspaceRole)?<FuelAttendantPage roles={[workspaceRole]}/> : active==='fuel-opening' && workspaceRole==='HEAD_LOGISTICS'?<FuelStockOpeningPage/> : active==='fuel-inventory' && ['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN'].includes(workspaceRole)?<FuelInventoryPage onOpenStockOpening={()=>navigate('fuel-opening')} canOpenStockOpening={workspaceRole==='HEAD_LOGISTICS'}/> : allowedPaths.has(active)&&tableKeys.includes(active as TableKey)
        ?<MasterPage key={active} table={active as TableKey} data={data} roles={[workspaceRole]} onReload={refresh} loadError={loadError} loading={loading} archiveReady={archiveReady}/>
        :<RoleHome role={workspaceRole} fullName={textValue(session.profile||{},'full_name')} onNavigate={navigate}/>}
    <nav className="v06-mobile-bottom-nav role-mobile-nav" aria-label="Navigasi cepat berdasarkan role">
      <button type="button" className={active==='overview'?'active':''} onClick={()=>navigate('overview')}><Layers3 size={20}/>Beranda</button>
      {mobileShortcuts.map(entry=><button type="button" key={entry.id} className={active===entry.id?'active':''}
        onClick={()=>navigate(entry.id)}><entry.icon size={20}/>{entry.label==='Pengajuan & Approval'?'Pengajuan':entry.label==='Antrean Pengisian BBM'?'Pengisian':entry.label==='Manajemen Stok Solar'?'Stok':entry.label==='Manajemen Akun'?'Akun':entry.label==='Pemetaan Atasan Site'?'Approval':entry.label==='Tanda Tangan Saya'?'TTD':entry.label==='Beli BBM (Nota)'?'Nota':entry.label}</button>)}
      <button type="button" onClick={()=>setMobileNav(true)} aria-label="Buka menu lainnya"><Menu size={20}/>Menu</button>
      <button type="button" className="mobile-logout-action" disabled={logoutBusy} onClick={()=>void performLogout()} aria-label="Logout dari HRB FAST"><LogOut size={20}/>Logout</button>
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
  const [retry,setRetry]=useState(0)
  const [passwordFlow,setPasswordFlow]=useState<PasswordFlow>(passwordFlowFromUrl)
  const [authLinkError]=useState(emailLinkError)
  const [screen,setScreen]=useState<'front'|'driver'|'admin'>(()=>emailLinkError()?'driver':'front')
  useEffect(()=>{
    if(!supabase){setChecking(false);return}
    let live=true
    supabase.auth.getUser().then(({data})=>{if(live){setUser(data.user);setChecking(false)}}).catch(()=>{if(live)setChecking(false)})
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      if(live){
        if (event === 'PASSWORD_RECOVERY') setPasswordFlow('recovery')
        if(session)refreshToken(session)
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
      let p,r
      try{
        [p,r]=await Promise.all([
          client.from('profiles').select('id,full_name,is_active,site_id,department_id').eq('id',user!.id).maybeSingle(),
          client.from('user_roles').select('role_code,is_active,site_id,station_id').eq('user_id',user!.id).eq('is_active',true)
        ])
      }catch(e){
        if(live){setSessionError('Tidak dapat terhubung ke server. Periksa sinyal internet lalu coba lagi.'+(e instanceof Error?' ('+e.message+')':''));setSessionData(null)}
        return
      }
      if(!live)return
      if(p.error||r.error){setSessionError((p.error?.message||r.error?.message)||'Tidak dapat memverifikasi akun.');setSessionData(null);return}
      if(!p.data?.is_active || !r.data?.length){setSessionError('Akun belum aktif atau belum memiliki role yang diizinkan. Hubungi Administrator.');setSessionData(null);return}
      const codes=(r.data||[]).map(x=>x.role_code)
      const staff=codes.some(c=>['APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN','FUEL_ATTENDANT','CENTRAL_LOGISTICS_ADMIN'].includes(c))
      if(staff)forgetAccount(user!.id)
      else{const ss=await client.auth.getSession();if(ss.data.session)rememberAccount(ss.data.session,String(p.data.full_name||''),codes.map(c=>roleLabels[c]||c).join(' · '))}
      if(!live)return
      setSessionError('');setSessionData({user:user!,profile:p.data,roles:codes})
    }
    void verify()
    return()=>{live=false}
  },[user,retry])
  async function login(e:string,p:string){
    if(!supabase)return 'Koneksi Supabase belum disiapkan.'
    skipFrontOnce()
    const {error}=await supabase.auth.signInWithPassword({email:e,password:p})
    if(error)cancelSkipFront()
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
    const uid=user?.id
    const {error}=await supabase.auth.signOut()
    if(error)throw error
    if(uid)forgetAccount(uid)
    setUser(null);setSessionData(null);setScreen('front')
  }
  if(!configured)return <SetupScreen/>
  if(checking || (user && !sessionData && !sessionError))return <Booting/>
  if(!user&&screen==='front')return <div className="ff-public"><FuelFront version={appVersion} onGo={()=>setScreen('driver')} onAdminTap={()=>setScreen('admin')}/></div>
  if(!user)return screen==='admin'
    ?<Login onLogin={login} onReset={resetPassword} initialMessage={authLinkError} title="Masuk Admin" subtitle="Admin Logistik · Super Admin" onBack={()=>setScreen('front')}/>
    :<Login onLogin={login} onReset={resetPassword} initialMessage={authLinkError} title="Masuk" subtitle="Driver · Atasan" showSaved onBack={()=>setScreen('front')}/>
  if(passwordFlow !== 'none')return <PasswordSetup mode={passwordFlow} onDone={()=>setPasswordFlow('none')}/>
  if(sessionError)return <div className="setup-screen"><div className="setup-card"><Brand/><div className="setup-divider"/><AlertCircle size={35} color="#ce6847"/><h1>Akses belum tersedia</h1><p>{sessionError}</p><p className="hint">Hubungi Administrator untuk mengaktifkan profil dan role akun Anda.</p><button className="btn primary" onClick={()=>{setSessionError('');setRetry(n=>n+1)}}>Coba lagi</button> <button className="btn outline" onClick={()=>void logout()}>Keluar akun <LogOut size={16}/></button></div></div>
  return sessionData?<Application session={sessionData} onLogout={logout}/>:<Booting/>
}
