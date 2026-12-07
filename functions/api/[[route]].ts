interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
}

interface CloudflareEnv {
  HOR_KATHA_KV?: KVNamespaceLike;
  GEMINI_API_KEY?: string;
  RESEND_API_KEY?: string;
  ADMIN_OTP_FROM_EMAIL?: string;
  ADMIN_OTP_WEBHOOK_URL?: string;
  EMAILJS_SERVICE_ID?: string;
  EMAILJS_TEMPLATE_ID?: string;
  EMAILJS_PUBLIC_KEY?: string;
  EMAILJS_PRIVATE_KEY?: string;
  DEFAULT_ADMIN_PASSWORD?: string;
}

interface PagesEventContext {
  request: Request;
  env: CloudflareEnv;
  params: Record<string, string | string[]>;
}

interface CommunityWordSubmission {
  id: string;
  wordDevanagari: string;
  wordRoman: string;
  olChiki?: string;
  meaningHindi: string;
  meaningEnglish: string;
  regionDialect: string;
  category: string;
  exampleSantali?: string;
  submittedByEmail: string;
  submittedByName: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: number;
  reviewedAt?: number;
}

interface CommunityVoiceNote {
  id: string;
  wordDevanagari: string;
  wordRoman: string;
  olChiki?: string;
  meaningHindi: string;
  regionDialect: string;
  audioDataUrl?: string;
  phoneticTip?: string;
  submittedByEmail: string;
  submittedByName: string;
  upvotes: number;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: number;
  reviewedAt?: number;
}

interface VillageEventNotice {
  id: string;
  title: string;
  eventType: string;
  eventDate: string;
  villageDistrict: string;
  regionDialect: string;
  description: string;
  organizerName: string;
  submittedByEmail: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: number;
  reviewedAt?: number;
}

interface AdminOperatorRecord {
  id: string;
  operatorId: string;
  name: string;
  passcode: string; // legacy plain text; always '' for new/updated records
  passcodeHash?: string;
  passcodeSalt?: string;
  roleLabel: string;
  isActive: boolean;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

interface AdminAuthRecord {
  passwordHash?: string;
  passwordSalt?: string;
  otpHash?: string;
  otpSalt?: string;
  otpExpiresAt?: number;
  otpAttempts?: number;
  lastOtpSentAt?: number;
  updatedAt?: number;
}

interface PersistentStore {
  adminGlobalState: {
    officialFestivalOverrides?: Record<string, { date: string; time: string; note?: string }>;
    adminLunarAnnouncement?: string;
    globalTickerText?: string;
    globalTickerEnabled?: boolean;
    updatedAt?: number;
  };
  userProfiles: Record<string, any>;
  communityWordSubmissions: CommunityWordSubmission[];
  communityVoiceNotes: CommunityVoiceNote[];
  villageEventNotices: VillageEventNotice[];
  operators: AdminOperatorRecord[];
  adminAuth?: AdminAuthRecord;
  sessionSecret?: string;
}

const SUPER_ADMIN_EMAIL = 'bosctechedu@gmail.com';
const KV_STORE_KEY = 'hor_katha_suite_store_v1';
const HERO_SLIDES_INDEX_KEY = 'hero_slides_index_v1';
const HERO_SLIDE_IMG_PREFIX = 'hero_slide_img:';
const SHARED_INDEX_KEY = 'shared_content_index_v1';
const SHARED_CONTENT_PREFIX = 'shared_content:';
const CONTENT_IMG_PREFIX = 'content_img:';

// Only admin-editable content datasets may be shared (never personal progress/drafts)
function isSharedContentKey(key: string): boolean {
  if (!/^hor_katha_[a-z0-9_]{2,60}$/.test(key)) return false;
  if (key === 'hor_katha_custom_hero_slides') return false;
  if (/_db$/.test(key) || /^hor_katha_cms_/.test(key)) return true;
  return [
    'hor_katha_inline_overrides',
    'hor_katha_custom_blocks',
    'hor_katha_hidden_blocks',
    'hor_katha_image_overrides',
    'hor_katha_hero_config',
    'hor_katha_quiz_db',
    'hor_katha_word_patches_v1',
    'hor_katha_learn_chars_v1',
    'hor_katha_learn_quiz_v1',
    'hor_katha_grammar_subjects_v1',
    'hor_katha_grammar_objects_v1',
    'hor_katha_grammar_verbs_v1',
    'hor_katha_custom_clans_v1',
    'hor_katha_custom_festivals_v2'
  ].includes(key);
}

const SHARED_HISTORY_PREFIX = 'shared_hist:';
const SHARED_RESET_RAW = '{"__boscReset":true}';
const SHARED_HISTORY_MAX = 20;
const SHARED_HISTORY_MAX_BYTES = 18 * 1024 * 1024;

type SharedHistoryEntry = { at: number; raw: string | null };

async function loadSharedHistory(env: CloudflareEnv, key: string): Promise<SharedHistoryEntry[]> {
  if (!env.HOR_KATHA_KV) return [];
  try {
    const raw = await env.HOR_KATHA_KV.get(SHARED_HISTORY_PREFIX + key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Keeps the value that is about to be replaced (null / reset = app's original content)
async function pushSharedHistory(env: CloudflareEnv, key: string, previousRaw: string | null): Promise<void> {
  if (!env.HOR_KATHA_KV) return;
  const prev = previousRaw === SHARED_RESET_RAW ? null : previousRaw;
  const hist = await loadSharedHistory(env, key);
  const next: SharedHistoryEntry[] = [{ at: Date.now(), raw: prev }];
  let bytes = prev ? prev.length : 0;
  for (const h of hist) {
    if (next.length >= SHARED_HISTORY_MAX) break;
    const size = h.raw ? h.raw.length : 0;
    if (bytes + size > SHARED_HISTORY_MAX_BYTES) break;
    bytes += size;
    next.push(h);
  }
  await env.HOR_KATHA_KV.put(SHARED_HISTORY_PREFIX + key, JSON.stringify(next));
}

async function loadSharedIndex(env: CloudflareEnv): Promise<{ version: number; keys: Record<string, number> }> {
  if (!env.HOR_KATHA_KV) return { version: 0, keys: {} };
  try {
    const raw = await env.HOR_KATHA_KV.get(SHARED_INDEX_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.keys && typeof parsed.keys === 'object') {
        return { version: Number(parsed.version) || 0, keys: parsed.keys };
      }
    }
  } catch {
    // ignore
  }
  return { version: 0, keys: {} };
}

let isolateMemoryStore: PersistentStore = {
  adminGlobalState: {},
  userProfiles: {},
  communityWordSubmissions: [],
  communityVoiceNotes: [],
  villageEventNotices: [],
  operators: [],
  adminAuth: {}
};

// ═══ Signed admin session tokens (server-issued; headers alone are never trusted) ═══
const ADMIN_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function b64urlEncode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(text: string): string {
  const pad = text.length % 4 === 0 ? '' : '='.repeat(4 - (text.length % 4));
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getSessionSecret(env: CloudflareEnv): Promise<string> {
  const store = await loadStore(env);
  if (store.sessionSecret && store.sessionSecret.length >= 32) return store.sessionSecret;
  const secret = randomHex(32);
  await saveStore(env, { ...store, sessionSecret: secret });
  return secret;
}

async function issueAdminToken(env: CloudflareEnv, role: 'super_admin' | 'operator', id: string): Promise<string> {
  const secret = await getSessionSecret(env);
  const payload = b64urlEncode(
    JSON.stringify({ role, id: id.toLowerCase(), exp: Date.now() + ADMIN_TOKEN_TTL_MS })
  );
  return `${payload}.${await hmacHex(secret, payload)}`;
}

async function readAdminToken(
  request: Request,
  env: CloudflareEnv
): Promise<{ role: string; id: string } | null> {
  const token = String(request.headers.get('x-bosc-admin-token') || '').trim();
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    const secret = await getSessionSecret(env);
    const expected = await hmacHex(secret, parts[0]);
    if (!constantTimeEqual(expected, parts[1])) return null;
    const data = JSON.parse(b64urlDecode(parts[0]));
    if (!data || typeof data.exp !== 'number' || Date.now() > data.exp) return null;
    return { role: String(data.role || ''), id: String(data.id || '').toLowerCase() };
  } catch {
    return null;
  }
}

// ═══ Login attempt limits (KV counters that expire after 15 minutes) ═══
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_MAX_PER_IP = 5;
const LOGIN_MAX_PER_ACCOUNT = 20;
const LOGIN_LOCK_MESSAGE =
  'बहुत बार गलत पासवर्ड डाला गया। सुरक्षा के लिए 15 मिनट बाद दोबारा कोशिश करें।';

function loginFailKeys(request: Request, scope: string, account: string): string[] {
  const ip = (request.headers.get('cf-connecting-ip') || 'unknown').trim();
  const acc = account.trim().toLowerCase() || 'none';
  return [`login_fail:${scope}:ip:${ip}:${acc}`, `login_fail:${scope}:acct:${acc}`];
}

async function readCount(env: CloudflareEnv, key: string): Promise<number> {
  if (!env.HOR_KATHA_KV) return 0;
  try {
    return Number((await env.HOR_KATHA_KV.get(key)) || '0') || 0;
  } catch {
    return 0;
  }
}

async function isLoginLocked(env: CloudflareEnv, request: Request, scope: string, account: string): Promise<boolean> {
  const [ipKey, acctKey] = loginFailKeys(request, scope, account);
  const [ipCount, acctCount] = await Promise.all([readCount(env, ipKey), readCount(env, acctKey)]);
  return ipCount >= LOGIN_MAX_PER_IP || acctCount >= LOGIN_MAX_PER_ACCOUNT;
}

async function recordLoginFail(env: CloudflareEnv, request: Request, scope: string, account: string): Promise<void> {
  if (!env.HOR_KATHA_KV) return;
  const keys = loginFailKeys(request, scope, account);
  await Promise.all(
    keys.map(async (key) => {
      const next = (await readCount(env, key)) + 1;
      try {
        await env.HOR_KATHA_KV!.put(key, String(next), { expirationTtl: LOGIN_WINDOW_SECONDS });
      } catch {
        // ignore
      }
    })
  );
}

async function clearLoginFail(env: CloudflareEnv, request: Request, scope: string, account: string): Promise<void> {
  if (!env.HOR_KATHA_KV) return;
  const [ipKey] = loginFailKeys(request, scope, account);
  try {
    await env.HOR_KATHA_KV.delete?.(ipKey);
  } catch {
    // ignore
  }
}

function publicOperator(op: AdminOperatorRecord) {
  const { passcode: _p, passcodeHash: _h, passcodeSalt: _s, ...rest } = op;
  return { ...rest, passcode: '' };
}

async function isSuperAdminReq(request: Request, env: CloudflareEnv): Promise<boolean> {
  const t = await readAdminToken(request, env);
  return Boolean(t && t.role === 'super_admin' && t.id === SUPER_ADMIN_EMAIL);
}

async function isEditorialAdminReq(
  request: Request,
  store: PersistentStore,
  env: CloudflareEnv
): Promise<boolean> {
  const t = await readAdminToken(request, env);
  if (!t) return false;
  if (t.role === 'super_admin' && t.id === SUPER_ADMIN_EMAIL) return true;
  if (t.role === 'operator' && t.id) {
    return (store.operators || []).some(
      (op) => op.isActive && op.operatorId.toLowerCase() === t.id
    );
  }
  return false;
}

function randomHex(bytesLen = 16): string {
  const bytes = new Uint8Array(bytesLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateSixDigitOtp(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashSecretWithSalt(secret: string, salt?: string): Promise<{ salt: string; hash: string }> {
  const finalSalt = salt || randomHex(16);
  const hash = await sha256Hex(`${finalSalt}::${secret}`);
  return { salt: finalSalt, hash };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function cleanEnvVar(value?: string): string {
  return String(value || '').trim().replace(/^["']|["']$/g, '').trim();
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function signStatelessOtpToken(
  payload: { email: string; otpHash: string; otpSalt: string; exp: number },
  secretSeed: string
): Promise<string> {
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = await sha256Hex(`${secretSeed}::${encoded}`);
  return `${encoded}.${sig}`;
}

async function verifyStatelessOtpToken(
  token: string,
  secretSeed: string
): Promise<{ email: string; otpHash: string; otpSalt: string; exp: number } | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = await sha256Hex(`${secretSeed}::${encoded}`);
    if (!constantTimeEqual(sig, expectedSig)) return null;
    const parsed = JSON.parse(fromBase64Url(encoded));
    if (!parsed?.otpHash || !parsed?.otpSalt || !parsed?.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function dispatchAdminOtpEmail(opts: {
  to: string;
  otp: string;
  expiresMinutes: number;
  resendApiKey?: string;
  fromEmail?: string;
  webhookUrl?: string;
  emailJs?: {
    serviceId?: string;
    templateId?: string;
    publicKey?: string;
    privateKey?: string;
  };
}): Promise<{ ok: boolean; error?: string }> {
  const { to, otp, expiresMinutes, resendApiKey, fromEmail, webhookUrl, emailJs } = opts;
  const subject = `[Santal Arsi] Admin Password OTP: ${otp}`;
  const text = [
    'Johar!',
    '',
    `Your Super Admin Password Verification OTP for Santal आ़रसी is: ${otp}`,
    '',
    `This code is valid for ${expiresMinutes} minutes and applies strictly to ${to}.`,
    'If you did not request this password change, please ignore this email.'
  ].join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;">
      <div style="font-size:12px;font-weight:700;color:#b45309;letter-spacing:0.08em;text-transform:uppercase;">BOSC Tech &amp; Edu · Santal Arsi</div>
      <h2 style="margin:8px 0 12px;color:#0f172a;font-size:20px;">Super Admin Email OTP Verification</h2>
      <p style="color:#475569;font-size:14px;line-height:1.5;margin:0 0 16px;">
        Use the 6-digit verification code below to set or reset the Super Admin password for <strong>${to}</strong>:
      </p>
      <div style="text-align:center;margin:20px 0;padding:16px;background:#fffbeb;border:2px dashed #f59e0b;border-radius:12px;">
        <span style="font-size:32px;font-weight:800;letter-spacing:0.25em;color:#92400e;font-family:monospace;">${otp}</span>
      </div>
      <p style="color:#64748b;font-size:12px;line-height:1.5;margin:0;">
        Valid for <strong>${expiresMinutes} minutes</strong>. Never share this OTP with anyone.
      </p>
    </div>
  `;

  if (emailJs?.serviceId && emailJs?.templateId && emailJs?.publicKey) {
    try {
      const payload: Record<string, any> = {
        service_id: emailJs.serviceId,
        template_id: emailJs.templateId,
        user_id: emailJs.publicKey,
        template_params: {
          to_email: to,
          email: to,
          otp,
          passcode: otp,
          time: `${expiresMinutes} minutes`,
          expires_in: `${expiresMinutes} minutes`,
          app_name: 'Santal Arsi',
          subject,
          message: `Your Santal Arsi Super Admin OTP is ${otp}. Valid for ${expiresMinutes} minutes.`
        }
      };
      if (emailJs.privateKey) {
        payload.accessToken = emailJs.privateKey;
      }
      const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        if (res.status === 403 || /non-browser/i.test(errText)) {
          return {
            ok: false,
            error:
              'EmailJS Security त्रुटि (403): EmailJS → Account → Security में "Allow EmailJS API for non-browser applications" को ON (Tick) करें, या EMAILJS_PRIVATE_KEY जोड़ें।'
          };
        }
        return {
          ok: false,
          error: `EmailJS त्रुटि (${res.status}): ${errText.slice(0, 160) || 'Service/Template/Public Key जांचें।'}`
        };
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to connect to EmailJS.' };
    }
  }

  if (webhookUrl) {
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, otp, subject, text, html, app: 'Santal Arsi', expiresMinutes })
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return { ok: false, error: `OTP webhook error (${res.status}): ${errBody.slice(0, 140)}` };
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'OTP webhook connection failed.' };
    }
  }

  if (resendApiKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromEmail || 'Santal Arsi Admin <onboarding@resend.dev>',
          to: [to],
          subject,
          text,
          html
        })
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as { message?: string } | null;
        return {
          ok: false,
          error: errData?.message || `Email provider error (${res.status}). Check RESEND_API_KEY / sender.`
        };
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to reach Resend email service.' };
    }
  }

  return { ok: false, error: 'Email OTP service is not configured.' };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

async function loadStore(env: CloudflareEnv): Promise<PersistentStore> {
  if (env.HOR_KATHA_KV) {
    try {
      const raw = await env.HOR_KATHA_KV.get(KV_STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          adminGlobalState: parsed.adminGlobalState || {},
          userProfiles: parsed.userProfiles || {},
          communityWordSubmissions: Array.isArray(parsed.communityWordSubmissions)
            ? parsed.communityWordSubmissions
            : [],
          communityVoiceNotes: Array.isArray(parsed.communityVoiceNotes)
            ? parsed.communityVoiceNotes
            : [],
          villageEventNotices: Array.isArray(parsed.villageEventNotices)
            ? parsed.villageEventNotices
            : [],
          operators: Array.isArray(parsed.operators) ? parsed.operators : [],
          adminAuth: parsed.adminAuth || {},
          sessionSecret: typeof parsed.sessionSecret === 'string' ? parsed.sessionSecret : undefined
        };
      }
    } catch {
      // Fallback cleanly to isolate memory store
    }
  }
  return isolateMemoryStore;
}

async function saveStore(env: CloudflareEnv, nextStore: PersistentStore): Promise<void> {
  isolateMemoryStore = nextStore;
  if (env.HOR_KATHA_KV) {
    try {
      await env.HOR_KATHA_KV.put(KV_STORE_KEY, JSON.stringify(nextStore));
    } catch {
      // Ignore KV write failure gracefully
    }
  }
}

async function parseJsonBody(request: Request): Promise<Record<string, any>> {
  try {
    return (await request.json()) as Record<string, any>;
  } catch {
    return {};
  }
}

export async function onRequest(context: PagesEventContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  // Health Check
  if (path === '/api/health' && method === 'GET') {
    return jsonResponse({
      status: 'ok',
      platform: 'cloudflare-pages',
      kvBound: Boolean(env.HOR_KATHA_KV),
      aiAvailable: Boolean(env.GEMINI_API_KEY),
      timestamp: new Date().toISOString()
    });
  }

  // Global Admin State (Read)
  if (path === '/api/global-state' && method === 'GET') {
    const store = await loadStore(env);
    return jsonResponse({
      success: true,
      adminGlobalState: store.adminGlobalState || {}
    });
  }

  // Global Admin State (Write)
  if (path === '/api/admin/global-state' && method === 'POST') {
    const store = await loadStore(env);
    if (!(await isEditorialAdminReq(request, store, env))) {
      return jsonResponse({ error: 'Admin or active Operator authorization required for global modifications.' }, 403);
    }
    const body = await parseJsonBody(request);
    const next: PersistentStore = {
      ...store,
      adminGlobalState: {
        officialFestivalOverrides:
          body.officialFestivalOverrides ?? store.adminGlobalState.officialFestivalOverrides ?? {},
        adminLunarAnnouncement:
          typeof body.adminLunarAnnouncement === 'string'
            ? body.adminLunarAnnouncement
            : store.adminGlobalState.adminLunarAnnouncement || '',
        globalTickerText:
          typeof body.globalTickerText === 'string'
            ? body.globalTickerText
            : store.adminGlobalState.globalTickerText || '',
        globalTickerEnabled:
          typeof body.globalTickerEnabled === 'boolean'
            ? body.globalTickerEnabled
            : Boolean(store.adminGlobalState.globalTickerEnabled),
        updatedAt: Date.now()
      }
    };
    await saveStore(env, next);
    return jsonResponse({ success: true, adminGlobalState: next.adminGlobalState });
  }

  // ═══ Shared admin content: every admin/operator edit saved for all visitors ═══
  // Index (tiny): GET /api/shared-content  -> { version, keys: { key: updatedAt } }
  // One key:      GET /api/shared-content/<key>?v=<updatedAt> -> raw JSON value (cacheable by version)
  // Save:         POST /api/admin/shared-content { key, value }   (admin/operator token)
  // Images:       POST /api/admin/content-img { dataUrl } -> { url }; GET /api/content-img/<id>
  if (path === '/api/shared-content' && method === 'GET') {
    const index = await loadSharedIndex(env);
    return new Response(JSON.stringify({ success: true, ...index }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' }
    });
  }

  if (path.startsWith('/api/shared-content/') && method === 'GET') {
    const key = decodeURIComponent(path.slice('/api/shared-content/'.length));
    if (!isSharedContentKey(key) || !env.HOR_KATHA_KV) return new Response('Not found', { status: 404 });
    const raw = await env.HOR_KATHA_KV.get(SHARED_CONTENT_PREFIX + key);
    if (raw === null) return new Response('Not found', { status: 404 });
    return new Response(raw, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': url.searchParams.get('v') ? 'public, max-age=31536000, immutable' : 'no-cache'
      }
    });
  }

  if (path === '/api/admin/shared-content' && method === 'POST') {
    const store = await loadStore(env);
    if (!(await isEditorialAdminReq(request, store, env))) {
      return jsonResponse({ error: 'लॉगिन की अवधि समाप्त हो गई है। कृपया दोबारा Admin लॉगिन करें।' }, 403);
    }
    if (!env.HOR_KATHA_KV) return jsonResponse({ error: 'Server storage उपलब्ध नहीं है।' }, 503);
    const body = await parseJsonBody(request);
    const key = String(body.key || '');
    if (!isSharedContentKey(key)) return jsonResponse({ error: 'यह डेटा साझा नहीं किया जा सकता।' }, 400);
    const raw = JSON.stringify(body.value === undefined ? null : body.value);
    if (raw.length > 20 * 1024 * 1024) return jsonResponse({ error: 'डेटा बहुत बड़ा है।' }, 413);
    const previous = await env.HOR_KATHA_KV.get(SHARED_CONTENT_PREFIX + key);
    if (previous === raw) {
      const idx = await loadSharedIndex(env);
      return jsonResponse({ success: true, key, updatedAt: idx.keys[key] || Date.now(), version: idx.version, unchanged: true });
    }
    await pushSharedHistory(env, key, previous);
    await env.HOR_KATHA_KV.put(SHARED_CONTENT_PREFIX + key, raw);
    const index = await loadSharedIndex(env);
    const now = Date.now();
    index.keys[key] = now;
    index.version = now;
    await env.HOR_KATHA_KV.put(SHARED_INDEX_KEY, JSON.stringify(index));
    return jsonResponse({ success: true, key, updatedAt: now, version: index.version });
  }

  // Change history of one shared key (newest first) — for Undo / पहले जैसा करें
  if (path === '/api/admin/shared-history' && method === 'GET') {
    const store = await loadStore(env);
    if (!(await isEditorialAdminReq(request, store, env))) {
      return jsonResponse({ error: 'लॉगिन की अवधि समाप्त हो गई है। कृपया दोबारा Admin लॉगिन करें।' }, 403);
    }
    const key = String(url.searchParams.get('key') || '');
    if (!isSharedContentKey(key)) return jsonResponse({ error: 'गलत key' }, 400);
    const hist = await loadSharedHistory(env, key);
    return jsonResponse({
      success: true,
      key,
      history: hist.map((h) => ({ at: h.at, size: h.raw === null ? 0 : h.raw.length, original: h.raw === null }))
    });
  }

  // Restore: { key, at } = go back to that saved version; { key, original: true } = app's own original content
  if (path === '/api/admin/shared-restore' && method === 'POST') {
    const store = await loadStore(env);
    if (!(await isEditorialAdminReq(request, store, env))) {
      return jsonResponse({ error: 'लॉगिन की अवधि समाप्त हो गई है। कृपया दोबारा Admin लॉगिन करें।' }, 403);
    }
    if (!env.HOR_KATHA_KV) return jsonResponse({ error: 'Server storage उपलब्ध नहीं है।' }, 503);
    const body = await parseJsonBody(request);
    const key = String(body.key || '');
    if (!isSharedContentKey(key)) return jsonResponse({ error: 'गलत key' }, 400);
    const current = await env.HOR_KATHA_KV.get(SHARED_CONTENT_PREFIX + key);
    let target: string | null = null;
    if (body.original === true) {
      target = null;
    } else {
      const hist = await loadSharedHistory(env, key);
      const at = Number(body.at);
      const entry = at ? hist.find((h) => h.at === at) : hist[0];
      if (!entry) return jsonResponse({ error: 'पिछला बदलाव नहीं मिला।' }, 404);
      target = entry.raw;
    }
    const stored = target === null ? SHARED_RESET_RAW : target;
    if (current !== stored) {
      await pushSharedHistory(env, key, current);
      await env.HOR_KATHA_KV.put(SHARED_CONTENT_PREFIX + key, stored);
    }
    const index = await loadSharedIndex(env);
    const now = Date.now();
    index.keys[key] = now;
    index.version = now;
    await env.HOR_KATHA_KV.put(SHARED_INDEX_KEY, JSON.stringify(index));
    return jsonResponse({ success: true, key, updatedAt: now, raw: stored });
  }

  if (path === '/api/admin/content-img' && method === 'POST') {
    const store = await loadStore(env);
    if (!(await isEditorialAdminReq(request, store, env))) {
      return jsonResponse({ error: 'लॉगिन की अवधि समाप्त हो गई है। कृपया दोबारा Admin लॉगिन करें।' }, 403);
    }
    if (!env.HOR_KATHA_KV) return jsonResponse({ error: 'Server storage उपलब्ध नहीं है।' }, 503);
    const body = await parseJsonBody(request);
    const dataUrl = String(body.dataUrl || '');
    if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(dataUrl) || dataUrl.length > 8 * 1024 * 1024) {
      return jsonResponse({ error: 'फ़ोटो सही नहीं है या बहुत बड़ी है।' }, 400);
    }
    const imgId = (await sha256Hex(dataUrl)).slice(0, 32);
    await env.HOR_KATHA_KV.put(CONTENT_IMG_PREFIX + imgId, dataUrl);
    return jsonResponse({ success: true, url: `/api/content-img/${imgId}` });
  }

  if (path.startsWith('/api/content-img/') && method === 'GET') {
    const imgId = path.slice('/api/content-img/'.length).replace(/[^a-f0-9]/gi, '');
    if (!imgId || !env.HOR_KATHA_KV) return new Response('Not found', { status: 404 });
    const dataUrl = await env.HOR_KATHA_KV.get(CONTENT_IMG_PREFIX + imgId);
    const match = dataUrl ? /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl) : null;
    if (!match) return new Response('Not found', { status: 404 });
    const bin = atob(match[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, {
      status: 200,
      headers: { 'Content-Type': match[1], 'Cache-Control': 'public, max-age=31536000, immutable' }
    });
  }

  // ═══ Homepage Hero Slides (shared for every visitor; images live in KV) ═══
  if (path === '/api/hero-slides' && method === 'GET') {
    let slides: any[] = [];
    if (env.HOR_KATHA_KV) {
      try {
        const raw = await env.HOR_KATHA_KV.get(HERO_SLIDES_INDEX_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.slides)) slides = parsed.slides;
        }
      } catch {
        slides = [];
      }
    }
    return new Response(JSON.stringify({ success: true, slides }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache'
      }
    });
  }

  if (path.startsWith('/api/hero-slides/img/') && method === 'GET') {
    const imgId = path.slice('/api/hero-slides/img/'.length).replace(/[^a-f0-9]/gi, '');
    if (!imgId || !env.HOR_KATHA_KV) return new Response('Not found', { status: 404 });
    const dataUrl = await env.HOR_KATHA_KV.get(HERO_SLIDE_IMG_PREFIX + imgId);
    const match = dataUrl ? /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl) : null;
    if (!match) return new Response('Not found', { status: 404 });
    const bin = atob(match[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': match[1],
        'Cache-Control': 'public, max-age=31536000, immutable'
      }
    });
  }

  if (path === '/api/admin/hero-slides' && method === 'POST') {
    const body = await parseJsonBody(request);
    if (!(await isSuperAdminReq(request, env))) {
      return jsonResponse({ error: 'लॉगिन की अवधि समाप्त हो गई है। कृपया लॉगआउट करके दोबारा लॉगिन करें।' }, 401);
    }
    if (!env.HOR_KATHA_KV) {
      return jsonResponse({ error: 'सर्वर स्टोरेज (KV) उपलब्ध नहीं है।' }, 500);
    }
    const incoming = Array.isArray(body.slides) ? body.slides.slice(0, 60) : null;
    if (!incoming) {
      return jsonResponse({ error: 'स्लाइड सूची नहीं मिली।' }, 400);
    }

    let previousImgIds: string[] = [];
    try {
      const raw = await env.HOR_KATHA_KV.get(HERO_SLIDES_INDEX_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.imgIds)) previousImgIds = parsed.imgIds;
      }
    } catch {
      previousImgIds = [];
    }

    const clip = (v: any, n: number) => String(v ?? '').slice(0, n);
    const usedImgIds: string[] = [];
    const nextSlides: any[] = [];
    for (const s of incoming) {
      if (!s || typeof s !== 'object') continue;
      let imageUrl = String(s.imageUrl || '').trim();
      if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(imageUrl)) {
        if (imageUrl.length > 8_000_000) {
          return jsonResponse({ error: 'एक तस्वीर बहुत बड़ी है। कृपया छोटी तस्वीर चुनें।' }, 413);
        }
        const imgId = (await sha256Hex(imageUrl)).slice(0, 32);
        if (!previousImgIds.includes(imgId) && !usedImgIds.includes(imgId)) {
          await env.HOR_KATHA_KV.put(HERO_SLIDE_IMG_PREFIX + imgId, imageUrl);
        }
        usedImgIds.push(imgId);
        imageUrl = '/api/hero-slides/img/' + imgId;
      } else if (imageUrl.startsWith('/api/hero-slides/img/')) {
        const imgId = imageUrl.slice('/api/hero-slides/img/'.length).replace(/[^a-f0-9]/gi, '');
        if (!imgId) continue;
        usedImgIds.push(imgId);
        imageUrl = '/api/hero-slides/img/' + imgId;
      } else if (!/^https:\/\//i.test(imageUrl)) {
        continue;
      }
      nextSlides.push({
        id: clip(s.id, 80) || `slide_${Date.now()}`,
        imageUrl,
        heading: clip(s.heading, 300),
        subheading: clip(s.subheading, 300),
        category: clip(s.category, 120),
        badge: clip(s.badge, 80),
        description: clip(s.description, 4000),
        locationOrDate: clip(s.locationOrDate, 200),
        accentColor: clip(s.accentColor, 80),
        createdAt: Number(s.createdAt) || Date.now()
      });
    }

    const uniqueUsed = Array.from(new Set(usedImgIds));
    await env.HOR_KATHA_KV.put(
      HERO_SLIDES_INDEX_KEY,
      JSON.stringify({ slides: nextSlides, imgIds: uniqueUsed, updatedAt: Date.now() })
    );
    for (const oldId of previousImgIds) {
      if (!uniqueUsed.includes(oldId)) {
        try {
          await env.HOR_KATHA_KV.delete?.(HERO_SLIDE_IMG_PREFIX + oldId);
        } catch {
          // ignore cleanup failure
        }
      }
    }
    return jsonResponse({ success: true, slides: nextSlides });
  }

  // Community Submissions
  if (path === '/api/community/submissions' && method === 'GET') {
    const store = await loadStore(env);
    const emailFilter = (url.searchParams.get('email') || '').trim().toLowerCase();
    const list = [...(store.communityWordSubmissions || [])].sort(
      (a, b) => (b.submittedAt || 0) - (a.submittedAt || 0)
    );
    const filtered = emailFilter
      ? list.filter((s) => s.submittedByEmail.toLowerCase() === emailFilter)
      : list;
    return jsonResponse({ success: true, submissions: filtered });
  }

  if (path === '/api/community/submissions' && method === 'POST') {
    const body = await parseJsonBody(request);
    const wordDevanagari = typeof body.wordDevanagari === 'string' ? body.wordDevanagari.trim() : '';
    const wordRoman = typeof body.wordRoman === 'string' ? body.wordRoman.trim() : '';
    const meaningHindi = typeof body.meaningHindi === 'string' ? body.meaningHindi.trim() : '';
    const meaningEnglish = typeof body.meaningEnglish === 'string' ? body.meaningEnglish.trim() : '';
    const submittedByEmail =
      typeof body.submittedByEmail === 'string' ? body.submittedByEmail.trim().toLowerCase() : '';

    if ((!wordDevanagari && !wordRoman) || !meaningHindi || !submittedByEmail) {
      return jsonResponse(
        { error: 'Word text, Hindi meaning, and signed-in email are required.' },
        400
      );
    }

    const store = await loadStore(env);
    const submission: CommunityWordSubmission = {
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      wordDevanagari: wordDevanagari || wordRoman,
      wordRoman: wordRoman || wordDevanagari,
      olChiki: typeof body.olChiki === 'string' ? body.olChiki.trim() : '',
      meaningHindi,
      meaningEnglish: meaningEnglish || meaningHindi,
      regionDialect:
        typeof body.regionDialect === 'string' && body.regionDialect.trim()
          ? body.regionDialect.trim()
          : 'संताल परगना',
      category:
        typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'community',
      exampleSantali: typeof body.exampleSantali === 'string' ? body.exampleSantali.trim() : '',
      submittedByEmail,
      submittedByName:
        typeof body.submittedByName === 'string' && body.submittedByName.trim()
          ? body.submittedByName.trim()
          : submittedByEmail.split('@')[0],
      status: 'pending',
      submittedAt: Date.now()
    };

    store.communityWordSubmissions = [submission, ...(store.communityWordSubmissions || [])].slice(0, 500);
    await saveStore(env, store);
    return jsonResponse({ success: true, submission });
  }

  const subReviewMatch = path.match(/^\/api\/admin\/submissions\/([^/]+)\/review$/);
  if (subReviewMatch && method === 'POST') {
    const store = await loadStore(env);
    if (!(await isEditorialAdminReq(request, store, env))) {
      return jsonResponse({ error: 'Admin or active Operator authorization required to review community words.' }, 403);
    }
    const id = decodeURIComponent(subReviewMatch[1]);
    const body = await parseJsonBody(request);
    const action = body.action;
    if (action !== 'approved' && action !== 'rejected') {
      return jsonResponse({ error: 'Action must be "approved" or "rejected".' }, 400);
    }
    let updatedItem: CommunityWordSubmission | null = null;
    store.communityWordSubmissions = (store.communityWordSubmissions || []).map((item) => {
      if (item.id === id) {
        updatedItem = { ...item, status: action, reviewedAt: Date.now() };
        return updatedItem;
      }
      return item;
    });
    if (!updatedItem) {
      return jsonResponse({ error: 'Submission not found.' }, 404);
    }
    await saveStore(env, store);
    return jsonResponse({ success: true, submission: updatedItem });
  }

  // Community Voice Notes
  if (path === '/api/community/voice-notes' && method === 'GET') {
    const store = await loadStore(env);
    const statusFilter = url.searchParams.get('status') || '';
    const list = [...(store.communityVoiceNotes || [])].sort(
      (a, b) => (b.submittedAt || 0) - (a.submittedAt || 0)
    );
    const filtered = statusFilter ? list.filter((v) => v.status === statusFilter) : list;
    return jsonResponse({ success: true, voiceNotes: filtered });
  }

  if (path === '/api/community/voice-notes' && method === 'POST') {
    const body = await parseJsonBody(request);
    const wordDevanagari = typeof body.wordDevanagari === 'string' ? body.wordDevanagari.trim() : '';
    const wordRoman = typeof body.wordRoman === 'string' ? body.wordRoman.trim() : '';
    const meaningHindi = typeof body.meaningHindi === 'string' ? body.meaningHindi.trim() : '';
    const submittedByEmail =
      typeof body.submittedByEmail === 'string' ? body.submittedByEmail.trim().toLowerCase() : '';
    const audioDataUrl = typeof body.audioDataUrl === 'string' ? body.audioDataUrl : '';

    if ((!wordDevanagari && !wordRoman) || !meaningHindi || !submittedByEmail) {
      return jsonResponse({ error: 'Word, Hindi meaning, and signed-in email are required.' }, 400);
    }
    if (audioDataUrl.length > 2_000_000) {
      return jsonResponse({ error: 'Audio clip too large (max ~1.5 MB).' }, 400);
    }

    const store = await loadStore(env);
    const voiceNote: CommunityVoiceNote = {
      id: `vn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      wordDevanagari: wordDevanagari || wordRoman,
      wordRoman: wordRoman || wordDevanagari,
      olChiki: typeof body.olChiki === 'string' ? body.olChiki.trim() : '',
      meaningHindi,
      regionDialect:
        typeof body.regionDialect === 'string' && body.regionDialect.trim()
          ? body.regionDialect.trim()
          : 'संताल परगना',
      audioDataUrl: audioDataUrl.startsWith('data:audio/') ? audioDataUrl : '',
      phoneticTip: typeof body.phoneticTip === 'string' ? body.phoneticTip.trim() : '',
      submittedByEmail,
      submittedByName:
        typeof body.submittedByName === 'string' && body.submittedByName.trim()
          ? body.submittedByName.trim()
          : submittedByEmail.split('@')[0],
      upvotes: 1,
      status: 'pending',
      submittedAt: Date.now()
    };

    store.communityVoiceNotes = [voiceNote, ...(store.communityVoiceNotes || [])].slice(0, 250);
    await saveStore(env, store);
    return jsonResponse({ success: true, voiceNote });
  }

  const voiceUpvoteMatch = path.match(/^\/api\/community\/voice-notes\/([^/]+)\/upvote$/);
  if (voiceUpvoteMatch && method === 'POST') {
    const id = decodeURIComponent(voiceUpvoteMatch[1]);
    const store = await loadStore(env);
    let updated: CommunityVoiceNote | null = null;
    store.communityVoiceNotes = (store.communityVoiceNotes || []).map((vn) => {
      if (vn.id === id) {
        updated = { ...vn, upvotes: (vn.upvotes || 0) + 1 };
        return updated;
      }
      return vn;
    });
    if (!updated) {
      return jsonResponse({ error: 'Voice note not found.' }, 404);
    }
    await saveStore(env, store);
    return jsonResponse({ success: true, voiceNote: updated });
  }

  const voiceReviewMatch = path.match(/^\/api\/admin\/voice-notes\/([^/]+)\/review$/);
  if (voiceReviewMatch && method === 'POST') {
    const store = await loadStore(env);
    if (!(await isEditorialAdminReq(request, store, env))) {
      return jsonResponse({ error: 'Admin or active Operator authorization required.' }, 403);
    }
    const id = decodeURIComponent(voiceReviewMatch[1]);
    const body = await parseJsonBody(request);
    const action = body.action;
    if (action !== 'approved' && action !== 'rejected') {
      return jsonResponse({ error: 'Invalid action.' }, 400);
    }
    let updated: CommunityVoiceNote | null = null;
    store.communityVoiceNotes = (store.communityVoiceNotes || []).map((vn) => {
      if (vn.id === id) {
        updated = { ...vn, status: action, reviewedAt: Date.now() };
        return updated;
      }
      return vn;
    });
    if (!updated) {
      return jsonResponse({ error: 'Voice note not found.' }, 404);
    }
    await saveStore(env, store);
    return jsonResponse({ success: true, voiceNote: updated });
  }

  // Village Cultural & Festival Event Notices
  if (path === '/api/community/events' && method === 'GET') {
    const store = await loadStore(env);
    const statusFilter = url.searchParams.get('status') || '';
    const list = [...(store.villageEventNotices || [])].sort(
      (a, b) => (b.submittedAt || 0) - (a.submittedAt || 0)
    );
    const filtered = statusFilter ? list.filter((e) => e.status === statusFilter) : list;
    return jsonResponse({ success: true, events: filtered });
  }

  if (path === '/api/community/events' && method === 'POST') {
    const body = await parseJsonBody(request);
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const eventDate = typeof body.eventDate === 'string' ? body.eventDate.trim() : '';
    const villageDistrict =
      typeof body.villageDistrict === 'string' ? body.villageDistrict.trim() : '';
    const submittedByEmail =
      typeof body.submittedByEmail === 'string' ? body.submittedByEmail.trim().toLowerCase() : '';

    if (!title || !eventDate || !villageDistrict || !submittedByEmail) {
      return jsonResponse(
        { error: 'Event title, date, village/district, and email are required.' },
        400
      );
    }

    const store = await loadStore(env);
    const notice: VillageEventNotice = {
      id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      eventType:
        typeof body.eventType === 'string' && body.eventType.trim()
          ? body.eventType.trim()
          : 'पर्व / सांस्कृतिक कार्यक्रम',
      eventDate,
      villageDistrict,
      regionDialect:
        typeof body.regionDialect === 'string' && body.regionDialect.trim()
          ? body.regionDialect.trim()
          : 'संताल परगना',
      description: typeof body.description === 'string' ? body.description.trim() : '',
      organizerName:
        typeof body.organizerName === 'string' && body.organizerName.trim()
          ? body.organizerName.trim()
          : submittedByEmail.split('@')[0],
      submittedByEmail,
      status: 'pending',
      submittedAt: Date.now()
    };

    store.villageEventNotices = [notice, ...(store.villageEventNotices || [])].slice(0, 300);
    await saveStore(env, store);
    return jsonResponse({ success: true, event: notice });
  }

  const eventReviewMatch = path.match(/^\/api\/admin\/events\/([^/]+)\/review$/);
  if (eventReviewMatch && method === 'POST') {
    const store = await loadStore(env);
    if (!(await isEditorialAdminReq(request, store, env))) {
      return jsonResponse({ error: 'Admin or active Operator authorization required.' }, 403);
    }
    const id = decodeURIComponent(eventReviewMatch[1]);
    const body = await parseJsonBody(request);
    const action = body.action;
    if (action !== 'approved' && action !== 'rejected') {
      return jsonResponse({ error: 'Invalid action.' }, 400);
    }
    let updated: VillageEventNotice | null = null;
    store.villageEventNotices = (store.villageEventNotices || []).map((ev) => {
      if (ev.id === id) {
        updated = { ...ev, status: action, reviewedAt: Date.now() };
        return updated;
      }
      return ev;
    });
    if (!updated) {
      return jsonResponse({ error: 'Event notice not found.' }, 404);
    }
    await saveStore(env, store);
    return jsonResponse({ success: true, event: updated });
  }

  // Community Hall of Fame Leaderboard
  if (path === '/api/community/leaderboard' && method === 'GET') {
    const store = await loadStore(env);
    type Entry = {
      email: string;
      name: string;
      region: string;
      approvedWords: number;
      approvedVoiceNotes: number;
      voiceUpvotes: number;
      approvedEvents: number;
      totalScore: number;
    };
    const map = new Map<string, Entry>();
    const ensure = (emailRaw: string, nameRaw: string, regionRaw: string): Entry => {
      const email = (emailRaw || 'contributor@horkatha.in').trim().toLowerCase();
      const existing = map.get(email);
      if (existing) {
        if (!existing.name && nameRaw) existing.name = nameRaw;
        if (!existing.region && regionRaw) existing.region = regionRaw;
        return existing;
      }
      const created: Entry = {
        email,
        name: (nameRaw || email.split('@')[0]).trim(),
        region: (regionRaw || 'संताल परगना (Dumka / Jharkhand)').trim(),
        approvedWords: 0,
        approvedVoiceNotes: 0,
        voiceUpvotes: 0,
        approvedEvents: 0,
        totalScore: 0
      };
      map.set(email, created);
      return created;
    };

    for (const w of store.communityWordSubmissions || []) {
      if (w.status === 'approved') {
        ensure(w.submittedByEmail, w.submittedByName, w.regionDialect).approvedWords += 1;
      }
    }
    for (const v of store.communityVoiceNotes || []) {
      if (v.status === 'approved') {
        const e = ensure(v.submittedByEmail, v.submittedByName, v.regionDialect);
        e.approvedVoiceNotes += 1;
        e.voiceUpvotes += v.upvotes || 0;
      }
    }
    for (const ev of store.villageEventNotices || []) {
      if (ev.status === 'approved') {
        ensure(ev.submittedByEmail, ev.organizerName, ev.regionDialect).approvedEvents += 1;
      }
    }

    const contributors = Array.from(map.values())
      .map((c) => ({
        ...c,
        totalScore:
          c.approvedWords * 15 +
          c.approvedVoiceNotes * 20 +
          c.voiceUpvotes * 5 +
          c.approvedEvents * 15
      }))
      .sort((a, b) => b.totalScore - a.totalScore);

    return jsonResponse({ success: true, contributors });
  }

  // Admin Users Summary
  if (path === '/api/admin/users-summary' && method === 'GET') {
    const store = await loadStore(env);
    if (!(await isEditorialAdminReq(request, store, env))) {
      return jsonResponse({ error: 'Admin authorization required.' }, 403);
    }
    const profiles = Object.values(store.userProfiles || {});
    const regionCounts: Record<string, number> = {};
    let googleVerifiedUsers = 0;

    const users = profiles
      .map((u: any) => {
        const region = u.villageRegion || 'अन्य क्षेत्र';
        regionCounts[region] = (regionCounts[region] || 0) + 1;
        if (u.authProvider === 'google' || u.emailVerified) {
          googleVerifiedUsers++;
        }
        const prefs = u.preferences || {};
        return {
          email: u.email,
          displayName: u.displayName || (u.email ? String(u.email).split('@')[0] : 'User'),
          villageRegion: region,
          photoURL: u.photoURL || '',
          authProvider: u.authProvider || 'email_pin',
          emailVerified: Boolean(u.emailVerified),
          bookmarksCount: Array.isArray(prefs.bookmarkedTabs) ? prefs.bookmarkedTabs.length : 0,
          customEventsCount: Array.isArray(prefs.personalCustomEvents)
            ? prefs.personalCustomEvents.length
            : 0,
          hasNotes: Boolean(prefs.personalNotes && String(prefs.personalNotes).trim()),
          createdAt: u.createdAt || 0,
          updatedAt: u.updatedAt || 0
        };
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    return jsonResponse({
      success: true,
      totalUsers: users.length,
      googleVerifiedUsers,
      regionCounts,
      users
    });
  }

  // STRICTLY Super Admin (bosctechedu@gmail.com) ONLY: List Operators
  if (path === '/api/admin/operators' && method === 'GET') {
    if (!(await isSuperAdminReq(request, env))) {
      return jsonResponse({ error: 'Only Super Admin (bosctechedu@gmail.com) can access operators.' }, 403);
    }
    const store = await loadStore(env);
    return jsonResponse({ success: true, operators: (store.operators || []).map(publicOperator) });
  }

  // STRICTLY Super Admin (bosctechedu@gmail.com) ONLY: Create or Update Operator
  if (path === '/api/admin/operators' && method === 'POST') {
    if (!(await isSuperAdminReq(request, env))) {
      return jsonResponse({ error: 'Only Super Admin (bosctechedu@gmail.com) can create or update operators.' }, 403);
    }
    const body = await parseJsonBody(request);
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    const operatorId = typeof body.operatorId === 'string' ? body.operatorId.trim() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
    const roleLabel =
      typeof body.roleLabel === 'string' && body.roleLabel.trim()
        ? body.roleLabel.trim()
        : 'Content & Dictionary Operator';
    const isActive = body.isActive !== undefined ? Boolean(body.isActive) : true;

    if (operatorId.toLowerCase() === SUPER_ADMIN_EMAIL) {
      return jsonResponse({ error: 'Super Admin email cannot be assigned as an Operator.' }, 400);
    }

    const store = await loadStore(env);
    const list = [...(store.operators || [])];

    if (id) {
      const idx = list.findIndex((op) => op.id === id);
      if (idx !== -1) {
        const existing = list[idx];
        if (passcode && passcode.length < 6) {
          return jsonResponse({ error: 'पासकोड कम से कम 6 अक्षरों का होना चाहिए।' }, 400);
        }
        const nextOp: AdminOperatorRecord = {
          ...existing,
          name: name || existing.name,
          roleLabel: body.roleLabel ? roleLabel : existing.roleLabel,
          isActive,
          updatedAt: Date.now()
        };
        if (passcode) {
          const digest = await hashSecretWithSalt(passcode);
          nextOp.passcode = '';
          nextOp.passcodeHash = digest.hash;
          nextOp.passcodeSalt = digest.salt;
        }
        list[idx] = nextOp;
        store.operators = list;
        await saveStore(env, store);
        return jsonResponse({
          success: true,
          operator: publicOperator(nextOp),
          operators: list.map(publicOperator)
        });
      }
    }

    if (!operatorId || operatorId.length < 3 || !name || passcode.length < 6) {
      return jsonResponse(
        { error: 'ऑपरेटर ID (कम से कम 3 अक्षर), नाम और पासकोड (कम से कम 6 अक्षर) अनिवार्य हैं।' },
        400
      );
    }

    if (list.some((op) => op.operatorId.toLowerCase() === operatorId.toLowerCase())) {
      return jsonResponse({ error: 'An Operator with this ID already exists.' }, 409);
    }

    const now = Date.now();
    const passDigest = await hashSecretWithSalt(passcode);
    const created: AdminOperatorRecord = {
      id: id || `op_${now}_${Math.random().toString(36).slice(2, 6)}`,
      operatorId,
      name,
      passcode: '',
      passcodeHash: passDigest.hash,
      passcodeSalt: passDigest.salt,
      roleLabel,
      isActive,
      createdBy: SUPER_ADMIN_EMAIL,
      createdAt: now,
      updatedAt: now
    };
    store.operators = [created, ...list];
    await saveStore(env, store);
    return jsonResponse({
      success: true,
      operator: publicOperator(created),
      operators: store.operators.map(publicOperator)
    });
  }

  // STRICTLY Super Admin (bosctechedu@gmail.com) ONLY: Delete Operator
  const opDeleteMatch = path.match(/^\/api\/admin\/operators\/([^/]+)$/);
  if (opDeleteMatch && method === 'DELETE') {
    if (!(await isSuperAdminReq(request, env))) {
      return jsonResponse({ error: 'Only Super Admin (bosctechedu@gmail.com) can delete operators.' }, 403);
    }
    const id = decodeURIComponent(opDeleteMatch[1]);
    const store = await loadStore(env);
    store.operators = (store.operators || []).filter((op) => op.id !== id);
    await saveStore(env, store);
    return jsonResponse({ success: true, operators: store.operators.map(publicOperator) });
  }

  // Operator Login Verification (Admin-created active Operators only)
  if (path === '/api/admin/operator-login' && method === 'POST') {
    const body = await parseJsonBody(request);
    const cleanId = typeof body.operatorId === 'string' ? body.operatorId.trim().toLowerCase() : '';
    const cleanPass = typeof body.passcode === 'string' ? body.passcode.trim() : '';
    if (!cleanId || !cleanPass || cleanId === SUPER_ADMIN_EMAIL) {
      return jsonResponse({ error: 'Invalid Operator ID or Passcode.' }, 401);
    }
    if (await isLoginLocked(env, request, 'operator', cleanId)) {
      return jsonResponse({ error: LOGIN_LOCK_MESSAGE }, 429);
    }
    const store = await loadStore(env);
    const candidate = (store.operators || []).find((op) => op.operatorId.toLowerCase() === cleanId);
    let passOk = false;
    if (candidate?.passcodeHash && candidate.passcodeSalt) {
      const digest = await hashSecretWithSalt(cleanPass, candidate.passcodeSalt);
      passOk = constantTimeEqual(digest.hash, candidate.passcodeHash);
    } else if (candidate?.passcode) {
      passOk = constantTimeEqual(candidate.passcode, cleanPass);
      if (passOk) {
        // Move this old plain-text passcode to a salted hash
        const digest = await hashSecretWithSalt(cleanPass);
        candidate.passcode = '';
        candidate.passcodeHash = digest.hash;
        candidate.passcodeSalt = digest.salt;
        await saveStore(env, store);
      }
    }
    if (!candidate || !passOk) {
      await recordLoginFail(env, request, 'operator', cleanId);
      return jsonResponse({ error: 'Invalid Operator ID or Passcode.' }, 401);
    }
    await clearLoginFail(env, request, 'operator', cleanId);
    const found = candidate;
    if (!found.isActive) {
      return jsonResponse(
        { error: 'यह ऑपरेटर खाता मुख्य एडमिन द्वारा अस्थायी रूप से बंद किया गया है।' },
        403
      );
    }
    return jsonResponse({
      success: true,
      adminToken: await issueAdminToken(env, 'operator', found.operatorId),
      operator: {
        id: found.id,
        operatorId: found.operatorId,
        name: found.name,
        roleLabel: found.roleLabel,
        isActive: found.isActive,
        createdBy: found.createdBy,
        createdAt: found.createdAt,
        updatedAt: found.updatedAt
      }
    });
  }

  // Super Admin Email OTP Configuration Status
  if (path === '/api/admin/otp-status' && method === 'GET') {
    const resendKey = cleanEnvVar(env.RESEND_API_KEY);
    const webhookUrl = cleanEnvVar(env.ADMIN_OTP_WEBHOOK_URL);
    const emailJsConfigured = Boolean(
      cleanEnvVar(env.EMAILJS_SERVICE_ID) &&
        cleanEnvVar(env.EMAILJS_TEMPLATE_ID) &&
        cleanEnvVar(env.EMAILJS_PUBLIC_KEY)
    );
    const store = await loadStore(env);
    const provider = emailJsConfigured
      ? 'emailjs'
      : webhookUrl
        ? 'webhook'
        : resendKey
          ? 'resend'
          : 'none';
    return jsonResponse({
      success: true,
      emailOtpConfigured: provider !== 'none',
      provider,
      targetEmail: SUPER_ADMIN_EMAIL,
      hasCustomServerPassword: Boolean(store.adminAuth?.passwordHash)
    });
  }

  // STRICTLY Super Admin (bosctechedu@gmail.com): Request 6-digit Email OTP
  if (path === '/api/admin/request-otp' && method === 'POST') {
    const body = await parseJsonBody(request);
    const cleanEmail = String(body.email || SUPER_ADMIN_EMAIL).trim().toLowerCase();
    if (cleanEmail !== SUPER_ADMIN_EMAIL) {
      return jsonResponse(
        { error: `Email OTP केवल मुख्य एडमिन (${SUPER_ADMIN_EMAIL}) के लिए ही भेजा जा सकता है।` },
        403
      );
    }

    const resendApiKey = cleanEnvVar(env.RESEND_API_KEY);
    const webhookUrl = cleanEnvVar(env.ADMIN_OTP_WEBHOOK_URL);
    const fromEmail = cleanEnvVar(env.ADMIN_OTP_FROM_EMAIL);
    const emailJs = {
      serviceId: cleanEnvVar(env.EMAILJS_SERVICE_ID),
      templateId: cleanEnvVar(env.EMAILJS_TEMPLATE_ID),
      publicKey: cleanEnvVar(env.EMAILJS_PUBLIC_KEY),
      privateKey: cleanEnvVar(env.EMAILJS_PRIVATE_KEY)
    };
    const hasEmailJs = Boolean(emailJs.serviceId && emailJs.templateId && emailJs.publicKey);

    if (!hasEmailJs && !resendApiKey && !webhookUrl) {
      return jsonResponse(
        {
          error:
            'Email OTP सेवा अभी कॉन्फ़िगर नहीं है। Cloudflare Variables में EMAILJS_SERVICE_ID / EMAILJS_TEMPLATE_ID / EMAILJS_PUBLIC_KEY या RESEND_API_KEY जोड़ें।',
          setupRequired: true
        },
        503
      );
    }

    const store = await loadStore(env);
    const now = Date.now();
    const lastSent = store.adminAuth?.lastOtpSentAt || 0;
    const elapsedMs = now - lastSent;
    if (elapsedMs < 45_000) {
      const waitSec = Math.ceil((45_000 - elapsedMs) / 1000);
      return jsonResponse(
        {
          error: `कृपया ${waitSec} सेकंड प्रतीक्षा करें और फिर नया OTP मंगाएं।`,
          retryAfterSeconds: waitSec
        },
        429
      );
    }

    const otp = generateSixDigitOtp();
    const { salt, hash } = await hashSecretWithSalt(otp);
    const exp = now + 10 * 60 * 1000;
    store.adminAuth = {
      ...(store.adminAuth || {}),
      otpHash: hash,
      otpSalt: salt,
      otpExpiresAt: exp,
      otpAttempts: 0,
      lastOtpSentAt: now
    };
    await saveStore(env, store);

    const mailResult = await dispatchAdminOtpEmail({
      to: SUPER_ADMIN_EMAIL,
      otp,
      expiresMinutes: 10,
      resendApiKey,
      fromEmail,
      webhookUrl,
      emailJs: hasEmailJs ? emailJs : undefined
    });

    if (!mailResult.ok) {
      store.adminAuth = {
        ...(store.adminAuth || {}),
        otpHash: undefined,
        otpSalt: undefined,
        otpExpiresAt: undefined,
        otpAttempts: 0,
        lastOtpSentAt: 0
      };
      await saveStore(env, store);
      return jsonResponse({ error: mailResult.error || 'Email OTP भेजने में त्रुटि हुई।' }, 502);
    }

    const tokenSecret =
      emailJs.privateKey ||
      resendApiKey ||
      emailJs.publicKey ||
      webhookUrl ||
      cleanEnvVar(env.GEMINI_API_KEY) ||
      'bosc_santalarsi_otp_key';
    const otpToken = await signStatelessOtpToken(
      { email: SUPER_ADMIN_EMAIL, otpHash: hash, otpSalt: salt, exp },
      tokenSecret
    );

    return jsonResponse({
      success: true,
      message: `6-अंकीय सत्यापन OTP (${SUPER_ADMIN_EMAIL}) के इनबॉक्स में भेज दिया गया है (10 मिनट मान्य)।`,
      expiresInSeconds: 600,
      otpToken
    });
  }

  // STRICTLY Super Admin (bosctechedu@gmail.com): Verify 6-digit Email OTP & Set New Password
  if (path === '/api/admin/verify-otp-password' && method === 'POST') {
    const body = await parseJsonBody(request);
    const cleanEmail = String(body.email || SUPER_ADMIN_EMAIL).trim().toLowerCase();
    const otp = String(body.otp || '').trim();
    const newPassword = String(body.newPassword || '').trim();
    const otpToken = String(body.otpToken || '').trim();

    if (cleanEmail !== SUPER_ADMIN_EMAIL) {
      return jsonResponse({ error: `केवल ${SUPER_ADMIN_EMAIL} मान्य है।` }, 403);
    }
    if (!/^\d{6}$/.test(otp)) {
      return jsonResponse({ error: 'कृपया 6 अंकों का सही OTP दर्ज करें।' }, 400);
    }
    if (newPassword.length < 6) {
      return jsonResponse({ error: 'नया Admin पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' }, 400);
    }

    const store = await loadStore(env);
    const auth = store.adminAuth || {};

    let activeHash = auth.otpHash;
    let activeSalt = auth.otpSalt;
    let activeExp = auth.otpExpiresAt;
    let usingStateless = false;

    if ((!activeHash || !activeSalt || !activeExp) && otpToken) {
      const tokenSecret =
        cleanEnvVar(env.EMAILJS_PRIVATE_KEY) ||
        cleanEnvVar(env.RESEND_API_KEY) ||
        cleanEnvVar(env.EMAILJS_PUBLIC_KEY) ||
        cleanEnvVar(env.ADMIN_OTP_WEBHOOK_URL) ||
        cleanEnvVar(env.GEMINI_API_KEY) ||
        'bosc_santalarsi_otp_key';
      const verifiedToken = await verifyStatelessOtpToken(otpToken, tokenSecret);
      if (verifiedToken && verifiedToken.email === SUPER_ADMIN_EMAIL) {
        activeHash = verifiedToken.otpHash;
        activeSalt = verifiedToken.otpSalt;
        activeExp = verifiedToken.exp;
        usingStateless = true;
      }
    }

    if (!activeHash || !activeSalt || !activeExp) {
      return jsonResponse(
        { error: 'कोई सक्रिय OTP नहीं मिला। कृपया पहले "Send Email OTP" पर क्लिक करें।' },
        400
      );
    }
    if (Date.now() > activeExp) {
      return jsonResponse(
        { error: 'OTP की समय-सीमा (10 मिनट) समाप्त हो गई है। कृपया नया OTP मंगाएं।' },
        400
      );
    }
    if (!usingStateless && (auth.otpAttempts || 0) >= 5) {
      return jsonResponse(
        { error: 'गलत OTP के 5 से अधिक प्रयास। सुरक्षा के लिए नया OTP मंगाएं।' },
        429
      );
    }

    const candidate = await hashSecretWithSalt(otp, activeSalt);
    if (!constantTimeEqual(candidate.hash, activeHash)) {
      if (!usingStateless) {
        store.adminAuth = {
          ...auth,
          otpAttempts: (auth.otpAttempts || 0) + 1
        };
        await saveStore(env, store);
        const remaining = Math.max(0, 5 - (store.adminAuth.otpAttempts || 0));
        return jsonResponse({ error: `अमान्य OTP। शेष प्रयास: ${remaining}` }, 401);
      }
      return jsonResponse({ error: 'अमान्य 6-अंकीय OTP। कृपया सही कोड दर्ज करें।' }, 401);
    }

    const passDigest = await hashSecretWithSalt(newPassword);
    store.adminAuth = {
      passwordHash: passDigest.hash,
      passwordSalt: passDigest.salt,
      otpHash: undefined,
      otpSalt: undefined,
      otpExpiresAt: undefined,
      otpAttempts: 0,
      lastOtpSentAt: 0,
      updatedAt: Date.now()
    };
    await saveStore(env, store);

    return jsonResponse({
      success: true,
      adminToken: await issueAdminToken(env, 'super_admin', SUPER_ADMIN_EMAIL),
      message: 'Email OTP सत्यापित! नया Super Admin पासवर्ड सुरक्षित रूप से सेव हो गया है।'
    });
  }

  // Google OAuth Verified Password Set/Reset Backup (strictly bosctechedu@gmail.com)
  if (path === '/api/admin/google-verify-password' && method === 'POST') {
    try {
      const authHeader = request.headers.get('authorization');
      const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const body = await parseJsonBody(request);
      const newPassword = String(body.newPassword || '').trim();

      if (!token) {
        return jsonResponse({ error: 'Google OAuth टोकन आवश्यक है।' }, 401);
      }
      if (newPassword.length < 6) {
        return jsonResponse({ error: 'नया Admin पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' }, 400);
      }

      const googleRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!googleRes.ok) {
        return jsonResponse({ error: 'Google सत्यापन विफल रहा। कृपया पुनः Google Sign-In करें।' }, 401);
      }

      const info = (await googleRes.json()) as { email?: string; email_verified?: boolean };
      const verifiedEmail = (info.email || '').trim().toLowerCase();
      if (verifiedEmail !== SUPER_ADMIN_EMAIL || info.email_verified === false) {
        return jsonResponse(
          {
            error: `अनुमति अस्वीकृत: केवल ${SUPER_ADMIN_EMAIL} से Google Sign-In करने पर ही पासवर्ड बदला जा सकता है।`
          },
          403
        );
      }

      const store = await loadStore(env);
      const passDigest = await hashSecretWithSalt(newPassword);
      store.adminAuth = {
        passwordHash: passDigest.hash,
        passwordSalt: passDigest.salt,
        otpHash: undefined,
        otpSalt: undefined,
        otpExpiresAt: undefined,
        otpAttempts: 0,
        lastOtpSentAt: 0,
        updatedAt: Date.now()
      };
      await saveStore(env, store);

      return jsonResponse({
        success: true,
        adminToken: await issueAdminToken(env, 'super_admin', SUPER_ADMIN_EMAIL),
        message: `Google खाता (${SUPER_ADMIN_EMAIL}) सत्यापित! नया Admin पासवर्ड सेव हो गया।`
      });
    } catch {
      return jsonResponse({ error: 'Google सत्यापन के दौरान सर्वर त्रुटि।' }, 500);
    }
  }

  // Super Admin Server-Synced Login Verification
  if (path === '/api/admin/super-login' && method === 'POST') {
    const body = await parseJsonBody(request);
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanPassword = String(body.password || '').trim();

    if (cleanEmail !== SUPER_ADMIN_EMAIL || !cleanPassword) {
      return jsonResponse({ error: `केवल ${SUPER_ADMIN_EMAIL} और सही पासवर्ड मान्य है।` }, 401);
    }
    if (await isLoginLocked(env, request, 'super', SUPER_ADMIN_EMAIL)) {
      return jsonResponse({ error: LOGIN_LOCK_MESSAGE }, 429);
    }

    const store = await loadStore(env);
    const auth = store.adminAuth;
    if (auth?.passwordHash && auth?.passwordSalt) {
      const candidate = await hashSecretWithSalt(cleanPassword, auth.passwordSalt);
      if (!constantTimeEqual(candidate.hash, auth.passwordHash)) {
        await recordLoginFail(env, request, 'super', SUPER_ADMIN_EMAIL);
        return jsonResponse({ error: 'अमान्य Super Admin पासवर्ड।' }, 401);
      }
      await clearLoginFail(env, request, 'super', SUPER_ADMIN_EMAIL);
      return jsonResponse({
        success: true,
        adminToken: await issueAdminToken(env, 'super_admin', SUPER_ADMIN_EMAIL),
        role: 'super_admin',
        email: SUPER_ADMIN_EMAIL,
        hasServerPassword: true
      });
    }

    const defaultPass = (env.DEFAULT_ADMIN_PASSWORD || 'admin123').trim();
    if (!constantTimeEqual(cleanPassword, defaultPass)) {
      await recordLoginFail(env, request, 'super', SUPER_ADMIN_EMAIL);
      return jsonResponse({ error: 'अमान्य Super Admin पासवर्ड।' }, 401);
    }

    return jsonResponse({
      success: true,
        adminToken: await issueAdminToken(env, 'super_admin', SUPER_ADMIN_EMAIL),
      role: 'super_admin',
      email: SUPER_ADMIN_EMAIL,
      hasServerPassword: false
    });
  }

  // User Email Login
  if (path === '/api/user/login' && method === 'POST') {
    const body = await parseJsonBody(request);
    const { email, displayName, passcodeHash, villageRegion } = body;
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return jsonResponse({ error: 'Valid email is required.' }, 400);
    }

    const store = await loadStore(env);
    const existing = store.userProfiles[cleanEmail];
    if (existing) {
      if (existing.passcodeHash && passcodeHash && existing.passcodeHash !== passcodeHash) {
        return jsonResponse({ error: 'Invalid personal passcode.' }, 401);
      }
      const updated = {
        ...existing,
        displayName: displayName || existing.displayName,
        villageRegion: villageRegion || existing.villageRegion,
        role: 'user',
        updatedAt: Date.now()
      };
      store.userProfiles[cleanEmail] = updated;
      await saveStore(env, store);
      return jsonResponse({ success: true, profile: updated });
    }

    const created = {
      email: cleanEmail,
      displayName: displayName || cleanEmail.split('@')[0],
      villageRegion: villageRegion || 'संताल परगना (Dumka / Jharkhand)',
      passcodeHash: passcodeHash || '',
      role: 'user',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      preferences: {
        preferredScript: 'roman',
        readingLangMode: 'all',
        fontScale: 'md',
        voiceProfileId: 'female_sita',
        speechRate: 0.94,
        dailyStudyGoalWords: 15,
        personalNotes: '',
        bookmarkedTabs: ['lunar_calendar', 'dashboard', 'phrasebook'],
        personalFestivalOverrides: {},
        personalCustomEvents: [],
        personalPrepChecks: {}
      }
    };
    store.userProfiles[cleanEmail] = created;
    await saveStore(env, store);
    return jsonResponse({ success: true, profile: created });
  }

  // Verified Google Login
  if (path === '/api/user/google-login' && method === 'POST') {
    try {
      const authHeader = request.headers.get('authorization');
      const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        return jsonResponse({ error: 'Authorization Bearer token is required.' }, 401);
      }

      const googleRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!googleRes.ok) {
        return jsonResponse({ error: 'Invalid or expired Google OAuth token.' }, 401);
      }

      const info = (await googleRes.json()) as {
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };
      const cleanEmail = info.email ? info.email.trim().toLowerCase() : '';
      if (!cleanEmail) {
        return jsonResponse({ error: 'Google account email could not be verified.' }, 400);
      }

      const store = await loadStore(env);
      const existing = store.userProfiles[cleanEmail];
      const verifiedProfile = existing
        ? {
            ...existing,
            email: cleanEmail,
            displayName: existing.displayName || info.name || cleanEmail.split('@')[0],
            photoURL: info.picture || existing.photoURL || '',
            emailVerified: Boolean(info.email_verified ?? true),
            authProvider: 'google',
            role: 'user',
            updatedAt: Date.now()
          }
        : {
            email: cleanEmail,
            displayName: info.name || cleanEmail.split('@')[0],
            photoURL: info.picture || '',
            emailVerified: Boolean(info.email_verified ?? true),
            authProvider: 'google',
            villageRegion: 'संताल परगना (Dumka / Jharkhand)',
            role: 'user',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            preferences: {
              preferredScript: 'roman',
              readingLangMode: 'all',
              fontScale: 'md',
              voiceProfileId: 'female_sita',
              speechRate: 0.94,
              dailyStudyGoalWords: 15,
              personalNotes: '',
              bookmarkedTabs: ['lunar_calendar', 'dashboard', 'phrasebook'],
              personalFestivalOverrides: {},
              personalCustomEvents: [],
              personalPrepChecks: {}
            }
          };

      store.userProfiles[cleanEmail] = verifiedProfile;
      await saveStore(env, store);
      return jsonResponse({ success: true, profile: verifiedProfile });
    } catch {
      return jsonResponse({ error: 'Failed to verify Google account.' }, 500);
    }
  }

  // Save User Profile Preferences
  if (path === '/api/user/profile' && method === 'POST') {
    const body = await parseJsonBody(request);
    const profile = body.profile;
    const cleanEmail = profile?.email ? String(profile.email).trim().toLowerCase() : '';
    if (!cleanEmail) {
      return jsonResponse({ error: 'Email profile required.' }, 400);
    }
    const store = await loadStore(env);
    const existing = store.userProfiles[cleanEmail] || {};
    store.userProfiles[cleanEmail] = {
      ...existing,
      ...profile,
      email: cleanEmail,
      role: 'user',
      updatedAt: Date.now()
    };
    await saveStore(env, store);
    return jsonResponse({ success: true, profile: store.userProfiles[cleanEmail] });
  }

  return jsonResponse({ error: 'API endpoint not found' }, 404);
}
