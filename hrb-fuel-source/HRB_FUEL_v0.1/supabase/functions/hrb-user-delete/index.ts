// HRB FAST — hapus permanen akun (hanya Super Admin). Tidak ada secret di client.
import { createClient } from 'npm:@supabase/supabase-js@2.76.1'
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}
const respond = (p: unknown, s = 200) => new Response(JSON.stringify(p), { status: s, headers: CORS })
const isUuid = (s: unknown): s is string => typeof s === 'string' &&
  /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(s)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return respond({ error: 'Method not allowed' }, 405)
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const anon = Deno.env.get('SUPABASE_ANON_KEY')
  if (!url || !key || !anon) return respond({ error: 'Konfigurasi server belum tersedia' }, 500)
  const auth = req.headers.get('Authorization') || ''
  const jwt = auth.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!jwt) return respond({ error: 'Sesi login diperlukan' }, 401)
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: { user }, error: ue } = await admin.auth.getUser(jwt)
  if (ue || !user) return respond({ error: 'Sesi tidak valid' }, 401)
  const { data: perm } = await admin.from('user_roles').select('role_code').eq('user_id', user.id)
    .eq('role_code', 'APP_ADMIN').eq('is_active', true).limit(1)
  if (!perm?.length) return respond({ error: 'Akses khusus Super Admin' }, 403)
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return respond({ error: 'Payload tidak valid' }, 400) }
  if (body.action !== 'delete' || !isUuid(body.user_id)) return respond({ error: 'Permintaan tidak valid' }, 400)
  const target = body.user_id as string
  if (target === user.id) return respond({ error: 'Akun sendiri tidak dapat dihapus' }, 403)
  const { data: tu } = await admin.auth.admin.getUserById(target)
  const email = tu?.user?.email?.toLowerCase()
  if (!email || String(body.confirm_email || '').trim().toLowerCase() !== email)
    return respond({ error: 'Konfirmasi email tidak cocok' }, 400)
  // Pemeriksaan histori dijalankan sebagai pemanggil (RPC memerlukan auth.uid() Super Admin).
  const caller = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } })
  const { data: chk, error: ce } = await caller.rpc('hrb_v12_purge_account', { p_target: target })
  if (ce) return respond({ error: ce.message }, 400)
  if (!chk?.allowed) return respond({ error: 'Akun punya histori transaksi atau dilindungi (' + (chk?.reasons || []).join(', ') + '). Gunakan Arsipkan.' }, 409)
  const { error: de } = await admin.auth.admin.deleteUser(target)
  if (de) {
    await admin.from('hrb_deleted_user_audit').update({ status: 'FAILED', error_note: de.message }).eq('deleted_user_id', target).eq('status', 'PENDING')
    return respond({ error: de.message }, 500)
  }
  await admin.from('hrb_deleted_user_audit').update({ status: 'DELETED', completed_at: new Date().toISOString() }).eq('deleted_user_id', target).eq('status', 'PENDING')
  return respond({ success: true, message: 'Akun dihapus permanen.' })
})
  if (ce) return respond({ error: ce.message }, 400)
  if (!chk?.allowed) return respond({ error: 'Akun memiliki histori/dilindungi: ' + (chk?.reasons || []).join(', ') + '. Gunakan Arsipkan.' }, 409)
  const { error: de } = await admin.auth.admin.deleteUser(target)
  if (de) return respond({ error: de.message }, 500)
  return respond({ success: true, message: 'Akun dihapus permanen.' })
})
