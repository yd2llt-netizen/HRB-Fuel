import { ArrowRight, BookUser, ClipboardCheck, ClipboardList, Database, Fuel, Gauge, House, MapPin, ShieldCheck, Truck, Users, Warehouse } from 'lucide-react'
import { roleLabels } from './lib'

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
  'overview','home-go','accounts','approval-map','fuel-requests','fuel-attendant',
  'tank-monitor','fuel-inventory','sites','departments','site_departments',
  'fuel_stations','fuel_tanks','units','nota-admin'
 ],
 HEAD_LOGISTICS:[
  'overview','home-go','fuel-requests','my-signature','tank-monitor','fuel-inventory',
  'fuel-opening','fuel-attendant','fuel_stations','fuel_tanks','units','nota-admin'
 ],
 SITE_LOGISTICS_ADMIN:['overview','home-go','fuel-requests','fuel-attendant','my-signature','tank-monitor','fuel-inventory','units','nota-admin'],
 DEPARTMENT_APPROVER:['overview','fuel-requests','my-signature'],
 FUEL_ATTENDANT:['overview','fuel-attendant','fuel-requests','nota-bbm'],
 DRIVER_OPERATOR:['overview','fuel-requests','nota-bbm'],
 CENTRAL_LOGISTICS_ADMIN:['overview','fuel-inventory','fuel-requests','units','fuel_tanks','nota-admin']
}

export const homeShortcuts:Record<string,readonly string[]>={
 APP_ADMIN:['tank-monitor','accounts','approval-map','nota-admin'],
 HEAD_LOGISTICS:['fuel-requests','tank-monitor','fuel-inventory','fuel-opening'],
 SITE_LOGISTICS_ADMIN:['fuel-requests','fuel-attendant','tank-monitor','my-signature'],
 DEPARTMENT_APPROVER:['fuel-requests','my-signature'],
 FUEL_ATTENDANT:['fuel-attendant','fuel-requests'],
 DRIVER_OPERATOR:['fuel-requests'],
 CENTRAL_LOGISTICS_ADMIN:['fuel-inventory','units','fuel-requests']
}

export const mobileShortcutOrder:Record<string,readonly string[]>={
 APP_ADMIN:['tank-monitor','accounts'],
 HEAD_LOGISTICS:['fuel-requests','tank-monitor'],
 SITE_LOGISTICS_ADMIN:['fuel-requests','fuel-attendant'],
 DEPARTMENT_APPROVER:['fuel-requests','my-signature'],
 FUEL_ATTENDANT:['fuel-attendant','fuel-requests'],
 DRIVER_OPERATOR:['fuel-requests','nota-bbm'],
 CENTRAL_LOGISTICS_ADMIN:['fuel-inventory','units']
}

export const shortcutMeta={
 'tank-monitor':{label:'Monitoring Tangki',detail:'',icon:Gauge},
 'nota-admin':{label:'Peta BBM',detail:'',icon:MapPin},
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


export function RoleHome({
 role,fullName,onNavigate
}:{role:string;fullName:string;onNavigate:(path:string)=>void}){
 const allowed=new Set(workspacePaths[role]||['overview'])
 const links=(homeShortcuts[role]||[]).filter(x=>allowed.has(x))
 const friendly=(fullName||'Pengguna').trim()
 return <div className="page-content">
  <div className="page-title role-home-title">
   <div>
    <h1>{friendly?('Selamat datang, '+friendly):'Beranda'}</h1>
    <p className="keep">{roleLabels[role]||'Pengguna'}</p>
   </div>
  </div>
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
    <ClipboardCheck size={18}/><p>Isi KM/HM awal saat mengajukan, dan KM/HM akhir setelah solar diisi.</p>
  </div>}
 </div>
}
