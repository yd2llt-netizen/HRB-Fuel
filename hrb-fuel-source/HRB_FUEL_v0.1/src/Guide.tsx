import { BookOpen } from 'lucide-react'

/** Panduan singkat per role. Isinya mengikuti alur aplikasi: Driver → Admin Logistik Site → Atasan/Kepala Site → Kepala Logistik. */
export type GuideSection={title:string;steps:string[]}

const FLOW='Alur pengajuan: Driver → Admin Logistik Site → Atasan/Kepala Site → Kepala Logistik. Setelah disetujui, voucher dipakai di pengisian, lalu driver mencatat KM/HM akhir.'

const DRIVER:GuideSection[]=[
 {title:'Mulai & akhiri perjalanan',steps:[
  'Di Beranda tekan GO. Pilih kendaraan, isi KM/HM awal, foto meter, lalu isi tujuan.',
  'Selama perjalanan berjalan, bilah di atas menunjukkan perjalanan aktif. Tekan "Selesai perjalanan" saat tiba, isi KM/HM akhir dan foto meter.',
  'Izinkan notifikasi supaya aplikasi mengingatkan bila perjalanan belum diakhiri.']},
 {title:'Isi BBM di SPBU',steps:[
  'Saat perjalanan aktif, tombol tengah berubah menjadi "Isi BBM".',
  'Foto nota, isi liter dan harga. Lokasi dicatat otomatis dari GPS.',
  'Semua nota tersimpan di tab Nota dan terhubung ke perjalanannya.']},
 {title:'Ajukan isi dari tangki site',steps:[
  'Ketuk tombol "Isi di Tangki" di bawah header. Tombol tengah berubah menjadi "Ajukan". Ketuk "Isi di SPBU" untuk kembali.',
  'Pilih kendaraan, isi KM/HM awal, pilih lokasi pengisian, jumlah liter, dan keperluan.',
  'Lokasi yang tampil abu-abu belum bisa dipakai. Alasannya tertulis di bawah nama lokasi; hubungi admin untuk melengkapinya.',
  FLOW]},
 {title:'Simpan laporan sebagai gambar',steps:[
  'Buka salah satu perjalanan atau nota di tab Perjalanan / Nota.',
  'Tekan simpan gambar untuk mendapat laporan KM/HM atau nota dalam bentuk PNG yang siap dibagikan.']},
 {title:'Akun, tema, dan aplikasi',steps:[
  'Tab Akun menampung beberapa akun di HP yang sama; ketuk untuk berpindah.',
  'Tombol bulan/matahari di atas mengganti tema terang dan gelap.',
  'Tombol Pasang di layar depan memasang aplikasi ke layar utama.',
  'Tombol kembali pada HP menutup layar yang terbuka lebih dulu; aplikasi baru tertutup bila Anda sudah di Beranda.']}
]

const APPROVER:GuideSection[]=[
 {title:'Menyetujui pengajuan',steps:[
  'Tab Persetujuan berisi pengajuan driver untuk site Anda. Yang menunggu keputusan Anda ditandai.',
  'Buka pengajuan, periksa unit, liter, KM/HM, dan keperluan, lalu pilih Setujui, Koreksi liter, atau Tolak.',
  'Menolak atau mengoreksi wajib disertai alasan.',
  FLOW]},
 {title:'Tanda tangan',steps:[
  'Buat tanda tangan di tab Tanda Tangan. Setiap persetujuan memakai tanda tangan tersimpan itu.',
  'Tanda tangan muncul pada voucher yang diterbitkan setelah persetujuan final.']},
 {title:'Akun & tema',steps:[
  'Tab Akun: ganti akun, mode kerja bila Anda punya lebih dari satu peran, dan keluar.',
  'Tombol bulan/matahari mengganti tema terang dan gelap.']}
]

const SITE_ADMIN:GuideSection[]=[
 {title:'Memeriksa pengajuan (pemeriksa pertama)',steps:[
  'Di Beranda, panel Pengajuan menampilkan yang menunggu keputusan Anda. Ketuk untuk membuka halaman Pengajuan & Approval.',
  'Periksa unit, liter, KM/HM awal dan keperluan. Setujui untuk meneruskan ke Atasan Site, atau koreksi / tolak dengan alasan.',
  FLOW]},
 {title:'Pengisian BBM',steps:[
  'Menu Antrean Pengisian BBM: scan QR unit, verifikasi voucher, lalu catat liter aktual.',
  'Stok tangki berkurang sekali, saat realisasi dicatat.']},
 {title:'Stok & monitoring',steps:[
  'Monitoring Tangki menampilkan isi tiap tangki, grafik 14 hari, dan mutasi. Tombol Template / Impor / Ekspor ada di bagian atas.',
  'Stok & Mutasi berisi penerimaan, transfer, dan stock opname.']},
 {title:'Tanda tangan & tema',steps:[
  'Menu Tanda Tangan Saya menyimpan tanda tangan untuk persetujuan.',
  'Tombol bulan/matahari mengganti tema terang dan gelap.']}
]

const HEAD:GuideSection[]=[
 {title:'Fokus: persetujuan final',steps:[
  'Beranda dibuka dengan panel "Perlu persetujuan Anda". Pengajuan yang sudah lolos Admin Site dan Atasan Site menunggu keputusan Anda di sini.',
  'Ketuk baris untuk membuka Pengajuan & Approval, lalu Setujui, Koreksi liter, atau Tolak (wajib beralasan).',
  FLOW]},
 {title:'Saldo awal & stok',steps:[
  'Saldo Awal Tangki ditetapkan sekali per tangki setelah diverifikasi.',
  'Monitoring Tangki dan Stok & Mutasi menunjukkan saldo, mutasi, dan stock opname semua site.']},
 {title:'Master & pengisian',steps:[
  'Tangki & Stasiun BBM serta Kendaraan & Mesin untuk data dasar.',
  'Antrean Pengisian BBM untuk memantau realisasi di lapangan.']},
 {title:'Tanda tangan & tema',steps:[
  'Menu Tanda Tangan Saya menyimpan tanda tangan untuk persetujuan final.',
  'Tombol bulan/matahari mengganti tema terang dan gelap.']}
]

const APP_ADMIN:GuideSection[]=[
 {title:'Memantau pengajuan',steps:[
  'Panel Pengajuan di Beranda ada paling atas: jumlah per tahap dan pengajuan terbaru. Ketuk untuk membuka detailnya.',
  FLOW]},
 {title:'Akun & akses',steps:[
  'Manajemen Akun → Per Stasiun: satu kartu untuk tiap stasiun/tangki. Di sana Anda menetapkan Atasan Site, Admin Logistik, Petugas Pengisian dan Driver, serta Kepala Logistik (global). Tanda Siap/Belum lengkap menunjukkan apa yang masih kurang.',
  'Manajemen Akun → Semua Akun: tambah karyawan baru, ubah nama/peran, aktif / nonaktif.',
  'Supaya driver bisa mengajukan di suatu lokasi, lokasi itu perlu: Atasan Site aktif, Admin Logistik Site aktif, dan satu Kepala Logistik aktif.']},
 {title:'Voucher BBM',steps:[
  'Setelah disetujui final, pengajuan menjadi Voucher BBM dengan nomor otomatis yang berurutan per site.',
  'Penomoran Voucher: atur format (mis. {SEQ:6}), reset urutan, kode barang, dan "Loncat ke nomor" agar melanjutkan buku voucher kertas.',
  'Tombol Voucher pada pengajuan yang sudah disetujui membuka tampilan voucher dan mencetak 3 lembar (putih, hijau, merah).']},
 {title:'Data master',steps:[
  'Site, Departemen, Relasi Site & Dept, Tangki & Stasiun BBM, dan Kendaraan & Mesin.',
  'Unit wajib memiliki jenis meter (KM atau HM) agar bisa diajukan.']},
 {title:'Stok & laporan',steps:[
  'Monitoring Tangki: isi tangki, grafik, dan impor/ekspor Excel riwayat.',
  'Peta BBM menampilkan lokasi nota pembelian BBM driver.']},
 {title:'Tampilan',steps:['Tombol bulan/matahari di bilah atas mengganti tema terang dan gelap.']}
]

const OTHER:GuideSection[]=[
 {title:'Pengajuan & pengisian',steps:[FLOW,'Gunakan menu di samping untuk membuka Pengajuan & Approval atau Antrean Pengisian BBM.']},
 {title:'Tampilan',steps:['Tombol bulan/matahari di bilah atas mengganti tema terang dan gelap.']}
]

export function guideFor(role:string):GuideSection[]{
 switch(role){
  case 'DRIVER_OPERATOR':return DRIVER
  case 'DEPARTMENT_APPROVER':return APPROVER
  case 'SITE_LOGISTICS_ADMIN':return SITE_ADMIN
  case 'HEAD_LOGISTICS':return HEAD
  case 'APP_ADMIN':return APP_ADMIN
  default:return OTHER
 }
}

export function GuideView({role}:{role:string}){
 const secs=guideFor(role)
 return <div className="guide">
  <div className="guide-hero"><BookOpen size={22}/><div><b>HRB FAST</b><small>Fuel Administration &amp; Stock Tracking · PT Hutan Rindang Banua</small></div></div>
  {secs.map((s,i)=><details key={s.title} className="guide-sec" open={i===0}>
   <summary>{s.title}</summary>
   <ol>{s.steps.map((t,j)=><li key={j}>{t}</li>)}</ol>
  </details>)}
 </div>
}

/** Halaman Panduan untuk shell admin (menu samping). */
export function GuidePage({role}:{role:string}){
 return <div className="page-content">
  <div className="page-title"><div><div className="eyebrow">BANTUAN</div><h1>Panduan</h1><p>Cara memakai HRB FAST sesuai peran Anda.</p></div></div>
  <GuideView role={role}/>
 </div>
}
