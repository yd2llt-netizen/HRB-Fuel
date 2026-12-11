// Membuat src/admin-dark.css: tema gelap NYATA untuk shell admin (menggantikan filter invert).
// Jalankan: node scripts/gen-admin-dark.mjs
// Cara kerja: setiap aturan CSS terang diterjemahkan ke warna gelap dengan pemetaan terkontrol
// (permukaan -> navy gelap, teks gelap -> terang, aksen/tombol tetap). Hasil di-commit; file ini hanya alat.
import fs from 'node:fs'
import postcss from 'postcss'

const FILES = ['styles', 'hrb-v06', 'fuellog-mobile', 'theme-navy', 'fast', 'mobile', 'ui2', 'pro', 'stock-ledger']
const SCOPE = 'html[data-theme=dark][data-shell=classic]'

// ---------- warna ----------
function parseColor(tok) {
  tok = tok.trim().toLowerCase()
  if (tok === 'white') return { r: 255, g: 255, b: 255, a: 1 }
  if (tok === 'black') return { r: 0, g: 0, b: 0, a: 1 }
  let m = tok.match(/^#([0-9a-f]{3,8})$/)
  if (m) {
    let h = m[1]
    if (h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join('')
    if (h.length !== 6 && h.length !== 8) return null
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 }
  }
  m = tok.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/)
  if (m) {
    let a = 1
    if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
    return { r: +m[1], g: +m[2], b: +m[3], a }
  }
  return null
}
function toHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2
  let h = 0, s = 0
  if (mx !== mn) {
    const d = mx - mn
    s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn)
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
    h *= 60
  }
  return { h, s: s * 100, l: l * 100 }
}
function fromHsl({ h, s, l }) {
  s /= 100; l /= 100
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l)
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) }
}
const hex = ({ r, g, b }, a) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('') + (a < 1 ? Math.round(a * 255).toString(16).padStart(2, '0') : '')

// kategori: 'bg' | 'text' | 'border'
function mapColor(c, cat) {
  const hsl = toHsl(c)
  let { h, s, l } = hsl
  if (cat === 'bg') {
    if (l < 80) return null                       // aksen / permukaan gelap: tetap
    if (c.a < .5) return null                     // lapisan tipis: tetap
    s = Math.min(s, 38)
    l = l >= 96 ? 13 - (100 - l) * 1.25 : 8 + (96 - l) * 0.9
    if (hsl.s < 18) { h = 217; s = 36 }          // netral -> navy korporat
  } else if (cat === 'text') {
    if (l > 50) { if (l >= 62) return null; l = 62 }  // sudah terang/menengah
    else l = 94 - l * 0.64
    s = Math.min(s, 72)
    if (hsl.s < 15) { h = 217; s = 24 }
  } else { // border
    if (l < 80) return null
    if (c.a < .35) return null
    l = 30 - (l - 80) * 0.75
    s = Math.min(s, 30)
    if (hsl.s < 15) { h = 217; s = 30 }
  }
  return hex(fromHsl({ h, s, l }), c.a)
}

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/g
function mapValue(val, cat) {
  let changed = false
  const out = val.replace(COLOR_RE, tok => {
    const c = parseColor(tok)
    if (!c) return tok
    const n = mapColor(c, cat)
    if (n) { changed = true; return n }
    return tok
  })
  return changed ? out : null
}
function propCat(prop) {
  if (/^(background|background-color|background-image)$/.test(prop)) return 'bg'
  if (/^(color|fill|stroke|caret-color|text-decoration-color|-webkit-text-fill-color)$/.test(prop)) return 'text'
  if (/^(border|border-(top|right|bottom|left|inline|block)(-\w+)?|border-color|outline|outline-color|column-rule)$/.test(prop)) return 'border'
  if (prop.startsWith('--')) {
    if (/(bg|card|soft|surface|panel)/.test(prop)) return 'bg'
    if (/(ink|text|fg|muted|mut)/.test(prop)) return 'text'
    if (/(border|line)/.test(prop)) return 'border'
  }
  return null
}

// ---------- selector ----------
function scopeSelector(sel) {
  sel = sel.trim()
  if (/^:root\b/.test(sel)) return sel.replace(/^:root/, SCOPE)
  if (/^html\b/.test(sel)) return null  // aturan html[...] sudah punya tema sendiri
  if (/^\.(fl2|ff|ff-[\w-]*|d-[\w-]*|ss-[\w-]*|pg-[\w-]*)\b/.test(sel)) return null  // khusus shell driver (sudah punya tema sendiri)
  if (/^body\b/.test(sel)) return SCOPE + ' ' + sel
  return SCOPE + ' ' + sel
}

const out = []
let ruleCount = 0
function handleRule(rule, parentWrap) {
  const sels = rule.selectors.map(scopeSelector).filter(Boolean)
  if (!sels.length) return
  // varian terjemahan bg lebih dulu agar bisa memutuskan perlindungan teks
  const decls = []
  let keepsLightAccentBg = false
  rule.walkDecls(d => {
    if (d.parent !== rule) return
    const cat = propCat(d.prop)
    if (!cat) return
    if (cat === 'bg') {
      // bg yang dipertahankan dan berwarna sedang/terang = aksen terang -> lindungi teks gelapnya
      for (const tok of d.value.match(COLOR_RE) || []) {
        const c = parseColor(tok); if (!c || c.a < .5) continue
        const hsl = toHsl(c)
        if (hsl.l >= 50 && hsl.l < 80 && hsl.s > 25) keepsLightAccentBg = true
      }
    }
    decls.push([d, cat])
  })
  const lines = []
  for (const [d, cat] of decls) {
    if (cat === 'text' && keepsLightAccentBg) continue
    const nv = mapValue(d.value, cat)
    if (nv) lines.push(`${d.prop}:${nv}${d.important ? '!important' : ''}`)
  }
  if (!lines.length) return
  ruleCount++
  const text = `${sels.join(',')}{${lines.join(';')}}`
  parentWrap.push(text)
}
function walkContainer(container, bucket) {
  container.each(node => {
    if (node.type === 'rule') handleRule(node, bucket)
    else if (node.type === 'atrule' && /^(media|supports)$/.test(node.name)) {
      const inner = []
      walkContainer(node, inner)
      if (inner.length) bucket.push(`@${node.name} ${node.params}{${inner.join('')}}`)
    }
  })
}

for (const f of FILES) {
  const css = fs.readFileSync(new URL(`../src/${f}.css`, import.meta.url), 'utf8')
  const root = postcss.parse(css)
  const bucket = []
  walkContainer(root, bucket)
  out.push(`/* ${f}.css */\n` + bucket.join('\n'))
}
const head = `/* HRB FAST · tema gelap shell admin (dihasilkan scripts/gen-admin-dark.mjs; dirapikan manual di admin-dark.extra.css).
 * Menggantikan filter invert pada <html>. Hanya berlaku saat html[data-theme=dark][data-shell=classic]. */\n`
fs.writeFileSync(new URL('../src/admin-dark.css', import.meta.url), head + out.join('\n') + '\n')
console.log('aturan dihasilkan:', ruleCount)
