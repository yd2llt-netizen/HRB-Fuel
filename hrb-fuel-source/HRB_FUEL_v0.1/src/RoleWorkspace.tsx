import { ArrowRight, BookUser, ClipboardCheck, ClipboardList, Database, Fuel, House, MapPin, ShieldCheck, Truck, Users, Warehouse } from 'lucide-react'
import { roleLabels } from './lib'
import { StockLedgerDashboard } from './StockLedgerDashboard'

/**
 * Only presentation preferences. All mutations and reads are still authorized
 * server-side. A user with multiple roles explicitly selects one workspace.
 */
export const workspaceOrder=[
 'APP_ADMIN','HEAD_LOGISTICS','SITE_LOGISTICS_ADMIN','DEPARTMENT_APPROVER',
 'FUEL_ATTENDANT','DRIVER_OPERATOR','CENTRAL_LOGISTICS_ADMIN'
] as const

export const workspacePaths:Record<string,readonly string[]>={
 APP_ADMIN:[
  'overview','accounts','approval-map','fuel-requests','fuel-attendant',
  'fuel-inventory','sites','departments','site_departments',
  'fuel_stations','fuel_tanks','units','roadmap','nota-admin'
 ],
 HEAD_LOGISTICS:[
  'overview','fuel-requests','my-signature','fuel-inventory',
  'fuel-opening','fuel-attendant','fuel_stations','fuel_tanks','units','nota-admin'
 ],
 SITE_LOGISTICS_ADMIN:['overview','fuel-requests','my-signature','fuel-inventory','nota-admin'],
 DEPARTMENT_APPROVER:['overview','fuel-requests','my-signature'],
 FUEL_ATTENDANT:['overview','fuel-attendant','fuel-requests','nota-bbm'],
 DRIVER_OPERATOR:['overview','fuel-requests','nota-bbm'],
 CENTRAL_LOGISTICS_ADMIN:['overview','fuel-inventory','fuel-requests','units','fuel_tanks','nota-admin']
}

export const homeShortcuts:Record<string,readonly string[]>={
 APP_ADMIN:['accounts','approval-map','fuel-inventory','units'],
 HEAD_LOGISTICS:['fuel-requests','fuel-inventory','fuel-opening','fuel-attendant'],
 SITE_LOGISTICS_ADMIN:['fuel-requests','fuel-inventory','my-signature'],
 DEPARTMENT_APPROVER:['fuel-requests','my-signature'],
 FUEL_ATTENDANT:['fuel-attendant','fuel-requests'],
 DRIVER_OPERATOR:['fuel-requests'],
 CENTRAL_LOGISTICS_ADMIN:['fuel-inventory','units','fuel-requests']
}

export const mobileShortcutOrder:Record<string,readonly string[]>={
 APP_ADMIN:['accounts','approval-map'],
 HEAD_LOGISTICS:['fuel-requests','fuel-inventory'],
 SITE_LOGISTICS_ADMIN:['fuel-requests','fuel-inventory'],
 DEPARTMENT_APPROVER:['fuel-requests','my-signature'],
 FUEL_ATTENDANT:['fuel-attendant','fuel-requests'],
 DRIVER_OPERATOR:['fuel-requests','nota-bbm'],
 CENTRAL_LOGISTICS_ADMIN:['fuel-inventory','units']
}

export const shortcutMeta={
 'accounts':{label:'Manajemen Akun',detail:'Kelola karyawan, akses dan role yang diizinkan.',icon:Users},
 'approval-map':{label:'Pemetaan Atasan Site',detail:'Tentukan pejabat persetujuan berdasarkan site pengisian.',icon:ShieldCheck},
 'fuel-requests':{label:'Pengajuan & Persetujuan',detail:'Lihat pengajuan dan tindak lanjut sesuai kewenangan Anda.',icon:ClipboardList},
 'fuel-attendant':{label:'Antrean Pengisian',detail:'Scan QR unit, verifikasi voucher dan realisasi BBM.',icon:Fuel},
 'fuel-inventory':{label:'Monitoring Stok Solar',detail:'Periksa saldo tangki, mutasi masuk/keluar, dan opname.',icon:Database},
 'fuel-opening':{label:'Saldo Awal Tangki',detail:'Verifikasi dan tetapkan saldo awal tangki sekali saja.',icon:Warehouse},
 'my-signature':{label:'Tanda Tangan Saya',detail:'Kelola tanda tangan untuk proses approval.',icon:ClipboardCheck},
 'units':{label:'Data Kendaraan & Mesin',detail:'Cari informasi unit dan identitas QR.',icon:Truck},
 'fuel_tanks':{label:'Master Tangki',detail:'Lihat detail tangki dan kapasitas solar.',icon:Warehouse},
 'fuel_stations':{label:'Stasiun Pengisian',detail:'Periksa lokasi stasiun BBM.',icon:MapPin},
 'sites':{label:'Master Site',detail:'Kelola lokasi operasional.',icon:House},
 'roadmap':{label:'Tahapan Pengembangan',detail:'Tinjau rencana modul berikutnya.',icon:BookUser}
} as const

const guidance:Record<string,string>={
 APP_ADMIN:'Kelola konfigurasi, hak akses, dan master aplikasi. Transaksi stok tetap mengikuti persetujuan pemilik kewenangan.',
 HEAD_LOGISTICS:'Pantau seluruh site, lakukan persetujuan final, dan kendalikan stok serta stock opname.',
 SITE_LOGISTICS_ADMIN:'Validasi pengajuan dan monitor seluruh stok serta transaksi pada site penugasan Anda.',
 DEPARTMENT_APPROVER:'Tinjau permohonan pengisian BBM yang menjadi kewenangan Kepala/Atasan Site.',
 FUEL_ATTENDANT:'Fokus pada voucher yang telah disetujui final, scan QR unit, dan pencatatan pengisian.',
 DRIVER_OPERATOR:'Ajukan kebutuhan solar dan ikuti perkembangan permohonan BBM Anda.',
 CENTRAL_LOGISTICS_ADMIN:'Pantau stok, mutasi solar dan data unit seluruh site tanpa mengubah saldo.'
}

export function RoleHome({
 role,fullName,onNavigate
}:{role:string;fullName:string;onNavigate:(path:string)=>void}){
 const allowed=new Set(workspacePaths[role]||['overview'])
 const links=(homeShortcuts[role]||[]).filter(x=>allowed.has(x))
 const friendly=(fullName||'Pengguna').trim()
 return <div className="page-content">
  <div className="page-title">
   <div>
    <div className="eyebrow">HRB FUEL · WORKSPACE PER JABATAN</div>
    <h1>{friendly?('Selamat datang, '+friendly):'Beranda'}</h1>
    <p>{roleLabels[role]||'Pengguna'} · {guidance[role]||'Gunakan fitur yang tersedia sesuai kewenangan akun.'}</p>
   </div>
  </div>
  <div className="role-home-intro">
   <div><span>MODE KERJA AKTIF</span><strong>{roleLabels[role]||role}</strong>
    <p>Menu disederhanakan sesuai tugas. Akun dengan beberapa role dapat memilih workspace melalui menu di samping.</p>
   </div><ShieldCheck size={36}/>
  </div>
  {['SITE_LOGISTICS_ADMIN','HEAD_LOGISTICS','CENTRAL_LOGISTICS_ADMIN'].includes(role)&&<StockLedgerDashboard mode="home"/>}
  <h2 className="role-home-heading">Akses cepat</h2>
  <div className="role-home-grid">
   {links.map(id=>{
    const meta=shortcutMeta[id as keyof typeof shortcutMeta]
    if(!meta)return null
    const Icon=meta.icon
    return <button type="button" key={id} className="role-home-link" onClick={()=>onNavigate(id)}>
     <span className="role-home-link-icon"><Icon size={23}/></span>
     <span className="role-home-link-copy">
      <strong>{meta.label}</strong>
      <small>{meta.detail}</small>
     </span>
     <ArrowRight size={18} className="role-home-arrow"/>
    </button>
   })}
  </div>
  {role==='DRIVER_OPERATOR'&&<div className="info-note" style={{marginTop:22}}>
    <ClipboardCheck size={18}/><p>Pengajuan baru wajib KM/HM Awal. Setelah solar direalisasikan, buka Pengajuan & Persetujuan dan catat KM/HM Akhir agar unit dapat diajukan kembali.</p>
  </div>}
 </div>
}
