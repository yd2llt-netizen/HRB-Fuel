// Build-time contract for the one canonical Cloudflare/GitHub application source.
// This script performs read-only checks; it never accesses Supabase or secrets.
import { existsSync, readFileSync } from 'node:fs'

const read = (p) => readFileSync(p, 'utf8')
const version = JSON.parse(read('package.json')).version
const marker = JSON.parse(read('public/hrb-deploy-check.json'))
const sw = read('public/sw.js')
const app = read('src/App.tsx')
const main = read('src/main.tsx')
const errors = []

if (existsSync('HRB_FUEL_v0.1')) {
  errors.push('Found duplicate HRB_FUEL_v0.1/ folder inside build directory. Move changes into this canonical folder.')
}
// Guard against a future update uploaded to root /package.json while Cloudflare
// still builds the older nested app. Older root copies are tolerated for now.
if (existsSync('../../package.json')) {
  const oldVersion = JSON.parse(read('../../package.json')).version
  const parts = s => String(s).split(/[.-]/).slice(0,3).map(x=>Number(x))
  const [a,b,c] = parts(version)
  const [x,y,z] = parts(oldVersion)
  if ([a,b,c,x,y,z].every(Number.isFinite) &&
      (x>a || (x===a && y>b) || (x===a && y===b && z>c))) {
    errors.push('Root package.json is newer than the canonical app. Move the root changes into hrb-fuel-source/HRB_FUEL_v0.1/ before releasing.')
  }
}
if (marker.app !== 'HRB FAST' || marker.ui !== 'v' + version) {
  errors.push('Deploy marker and package.json version must match HRB FAST v' + version)
}
if (!sw.includes("const VERSION = 'hrb-fast-v" + version + "'")) {
  errors.push('PWA service worker cache version does not match v' + version)
}
if (!app.includes("const appVersion='HRB FAST v" + version + "'")) {
  errors.push('Visible application version does not match v' + version)
}
if (!main.includes("import './mobile.css'") || !main.includes('initMobileTables()')) {
  errors.push('Mobile layout styles or card initialization missing from deployed entry point')
}
if (!existsSync('src/mobile.css') || !existsSync('src/mobileTables.ts')) {
  errors.push('Mobile v0.9.2 source files missing from canonical directory')
}

if (errors.length) {
  errors.forEach(x => process.stderr.write('RELEASE ERROR: ' + x + '\n'))
  process.exit(1)
}
process.stdout.write('Verified canonical HRB FAST v' + version + ' / mobile UI / PWA / deploy marker.\n')
