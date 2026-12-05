import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const e = process.env;
export const cfg = {
  port: +e.PORT || 3000,
  prod: e.NODE_ENV === 'production',
  secret: e.SESSION_SECRET || 'dev-secret-change-me-dev-secret-change-me',
  dbPath: e.DB_PATH || './data/repwise.db',
  media: e.MEDIA_DIR || './private-media',
  origin: e.APP_ORIGIN || '',
  trustProxy: e.TRUST_PROXY === '1',
  rzpId: e.RAZORPAY_KEY_ID || '',
  rzpSecret: e.RAZORPAY_KEY_SECRET || '',
  rzpHook: e.RAZORPAY_WEBHOOK_SECRET || '',
  mailKey: e.RESEND_API_KEY || '',
  mailFrom: e.MAIL_FROM || '',
  // External API base URLs. They only change in automated tests (which point them at local fake servers).
  rzpApi: e.RAZORPAY_API_BASE || 'https://api.razorpay.com',
  mailApi: e.RESEND_API_BASE || 'https://api.resend.com',
  google: {
    clientId: e.GOOGLE_CLIENT_ID || '', clientSecret: e.GOOGLE_CLIENT_SECRET || '', redirect: e.GOOGLE_REDIRECT_URI || '',
    calendarId: e.GOOGLE_CALENDAR_ID || 'primary',
    authBase: e.GOOGLE_AUTH_BASE || 'https://accounts.google.com', oauthBase: e.GOOGLE_OAUTH_BASE || 'https://oauth2.googleapis.com', apiBase: e.GOOGLE_API_BASE || 'https://www.googleapis.com',
  },
  tokenKey: e.TOKEN_ENCRYPTION_KEY || '',          // 32 random bytes, base64. Encrypts the Google refresh token at rest.
  meetingProvider: e.MEETING_PROVIDER || 'auto',   // auto = Google Meet when connected, else the coach pastes a link; jitsi = old generated rooms
  meetingBase: e.MEETING_BASE || 'https://meet.jit.si',
  // Coaching policy (all editable by environment variable)
  cancelWindowH: +e.CANCEL_WINDOW_HOURS || 24,     // full refund when the member cancels at least this long before the start
  rescheduleWindowH: +e.RESCHEDULE_WINDOW_HOURS || 24,
  maxReschedules: e.MAX_RESCHEDULES === undefined ? 2 : +e.MAX_RESCHEDULES,
  holdMin: +e.BOOKING_HOLD_MINUTES || 15,          // how long a slot is held while the member pays
  minNoticeH: e.BOOKING_MIN_NOTICE_HOURS === undefined ? 2 : +e.BOOKING_MIN_NOTICE_HOURS,
  bufferMin: +e.BOOKING_BUFFER_MINUTES || 0,       // gap kept free around every session
  horizonDays: +e.BOOKING_HORIZON_DAYS || 60,
  renewWindowDays: +e.RENEW_WINDOW_DAYS || 7,      // prepaid plans can be renewed this many days before they end
  chatWindowDays: e.CHAT_WINDOW_DAYS === undefined ? 30 : +e.CHAT_WINDOW_DAYS, // chat stays open this long after a session ends
  chatEditMinutes: e.CHAT_EDIT_MINUTES === undefined ? 60 : +e.CHAT_EDIT_MINUTES, // how long a sender can edit a message (0 = no limit)
  // AI ecosystem. The key lives only on the server. AI_PROVIDER: anthropic | openai | mock (mock is refused in production). Empty = AI features report "not configured".
  ai: {
    provider: (e.AI_PROVIDER || '').toLowerCase(), key: e.AI_API_KEY || '', model: e.AI_MODEL || '', baseUrl: e.AI_BASE_URL || '',
    dailyLimit: e.AI_DAILY_LIMIT === undefined ? 30 : +e.AI_DAILY_LIMIT,                  // Pro members
    freeDailyLimit: e.AI_FREE_DAILY_LIMIT === undefined ? 10 : +e.AI_FREE_DAILY_LIMIT,    // members without a paid plan
    coachingDailyLimit: e.AI_COACHING_DAILY_LIMIT === undefined ? 60 : +e.AI_COACHING_DAILY_LIMIT,
    perMinute: +e.AI_RATE_PER_MIN || 8, maxOutputTokens: +e.AI_MAX_OUTPUT_TOKENS || 1500, timeoutMs: +e.AI_TIMEOUT_MS || 45000,
  },
  chatBlockContacts: e.CHAT_BLOCK_CONTACTS !== 'off',  // refuse phone numbers and emails in messages, so people keep contact details private
  businessName: e.BUSINESS_NAME || 'Repwise', businessGstin: e.BUSINESS_GSTIN || '', supportEmail: e.SUPPORT_EMAIL || '',
};
cfg.rzp = !!(cfg.rzpId && cfg.rzpSecret);
cfg.googleReady = !!(cfg.google.clientId && cfg.google.clientSecret && cfg.tokenKey);
if (cfg.prod && cfg.google.clientId && !cfg.tokenKey) throw new Error('Set TOKEN_ENCRYPTION_KEY (32 random bytes, base64) to use the Google integration in production.');
if (cfg.prod && cfg.rzp && !cfg.rzpHook) console.warn('RAZORPAY_WEBHOOK_SECRET is not set: renewals, failed payments and refunds cannot be synchronised.');
if (cfg.prod && (!e.SESSION_SECRET || e.SESSION_SECRET.length < 32)) throw new Error('Set SESSION_SECRET (32+ characters) in production.');
cfg.aiReady = () => !!(cfg.ai.provider && (cfg.ai.provider === 'mock' ? !cfg.prod : cfg.ai.key));
if (cfg.prod && cfg.ai.provider === 'mock') throw new Error('AI_PROVIDER=mock is for development only. Use anthropic or openai in production.');
