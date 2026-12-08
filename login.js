/* HOLLOW GANG – login.js
 * Real Supabase Auth: sign in, sign up (email verification), password recovery.
 * Only the public anon key belongs here. NEVER put the service-role key in this file.
 */

// ====== CONFIG: paste your values from Supabase > Project Settings > API ======
const SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR-ANON-PUBLIC-KEY';
const AFTER_LOGIN_URL = 'dashboard.html';      // PLANNED page: create it next
const RESET_PAGE_URL = 'reset-password.html';  // PLANNED page: create it next
// ===========================================================================

const configured = !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.includes('YOUR-ANON');
const sb = configured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const $ = (id) => document.getElementById(id);
const els = {
  form: $('auth-form'), email: $('email'), password: $('password'), confirm: $('confirm'),
  confirmBlock: $('confirm-block'), passwordBlock: $('password-block'),
  submit: $('submit'), message: $('message'), title: $('title'), subtitle: $('subtitle'),
  forgotRow: $('forgot-row'), showForgot: $('show-forgot'),
  switchMode: $('switch-mode'), switchText: $('switch-text'), toggle: $('toggle-password'),
};

let mode = 'login'; // 'login' | 'register' | 'forgot'
let failedAttempts = 0;
let lockedUntil = 0;

const COPY = {
  login:    { title: 'Welcome back',      sub: 'Sign in to your account.',            btn: 'Sign in',         sw: ['No account yet?', 'Create one'] },
  register: { title: 'Create account',    sub: 'Join HOLLOW GANG.',                   btn: 'Create account',  sw: ['Already have an account?', 'Sign in'] },
  forgot:   { title: 'Reset password',    sub: "We'll email you a reset link.",       btn: 'Send reset link', sw: ['Remembered it?', 'Back to sign in'] },
};

function setMode(next) {
  mode = next;
  const c = COPY[mode];
  els.title.textContent = c.title;
  els.subtitle.textContent = c.sub;
  els.submit.textContent = c.btn;
  els.switchText.textContent = c.sw[0];
  els.switchMode.textContent = c.sw[1];
  els.passwordBlock.classList.toggle('hidden', mode === 'forgot');
  els.confirmBlock.classList.toggle('hidden', mode !== 'register');
  els.forgotRow.classList.toggle('hidden', mode !== 'login');
  els.password.autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  showMessage('');
}

function showMessage(text, type) {
  els.message.textContent = text;           // textContent: never inject HTML
  els.message.className = 'msg' + (text ? ' ' + type : '');
}

function setBusy(busy) {
  els.submit.disabled = busy;
  if (busy) els.submit.textContent = 'Please wait…';
  else els.submit.textContent = COPY[mode].btn;
}

// ---------- validation (client-side convenience; the server is the real check) ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(email, password, confirm) {
  if (!EMAIL_RE.test(email)) return 'Enter a valid email address.';
  if (mode === 'forgot') return null;
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (mode === 'register') {
    if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return 'Use at least one letter and one number.';
    if (password !== confirm) return 'Passwords do not match.';
  }
  return null;
}

// Generic messages avoid revealing whether an email is registered.
function friendlyError(err) {
  const m = (err && err.message || '').toLowerCase();
  if (m.includes('email not confirmed')) return 'Please verify your email first. Check your inbox.';
  if (m.includes('invalid login')) return 'Incorrect email or password.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Too many attempts. Please wait a moment and try again.';
  if (m.includes('network') || m.includes('fetch')) return 'Network problem. Check your connection.';
  return 'Something went wrong. Please try again.';
}

// ---------- actions ----------
async function doLogin(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;

  // Suspended or deleted accounts must not proceed. (Real enforcement is RLS; this is UX.)
  const { data: profile } = await sb.from('profiles').select('status').eq('id', data.user.id).maybeSingle();
  if (profile && profile.status !== 'active') {
    await sb.auth.signOut();
    throw new Error('ACCOUNT_INACTIVE');
  }
  window.location.href = AFTER_LOGIN_URL;
}

async function doRegister(email, password) {
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: { emailRedirectTo: new URL(AFTER_LOGIN_URL, window.location.href).href },
  });
  if (error) throw error;
  // With email verification on, no session is returned until the link is clicked.
  if (data.session) { window.location.href = AFTER_LOGIN_URL; return; }
  showMessage('Account created. Check your email and click the verification link, then sign in.', 'success');
}

async function doForgot(email) {
  const { error } = await sb.auth.resetPasswordForEmail(email, {
    redirectTo: new URL(RESET_PAGE_URL, window.location.href).href,
  });
  if (error) throw error;
  showMessage('If that email has an account, a reset link is on its way.', 'success');
}

// ---------- events ----------
els.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!sb) { showMessage('Set SUPABASE_URL and SUPABASE_ANON_KEY at the top of login.js.', 'error'); return; }

  if (Date.now() < lockedUntil) {
    const s = Math.ceil((lockedUntil - Date.now()) / 1000);
    showMessage(`Too many failed attempts. Try again in ${s}s.`, 'error');
    return;
  }

  const email = els.email.value.trim().toLowerCase();
  const password = els.password.value;
  const confirm = els.confirm.value;

  const problem = validate(email, password, confirm);
  if (problem) { showMessage(problem, 'error'); return; }

  showMessage('');
  setBusy(true);
  try {
    if (mode === 'login') await doLogin(email, password);
    else if (mode === 'register') await doRegister(email, password);
    else await doForgot(email);
    failedAttempts = 0;
  } catch (err) {
    if (mode === 'login') {
      failedAttempts += 1;
      // UX throttle only. Real rate limiting is enforced by Supabase on the server.
      if (failedAttempts >= 5) { lockedUntil = Date.now() + 30000; failedAttempts = 0; }
    }
    if (err && err.message === 'ACCOUNT_INACTIVE') showMessage('This account is not active. Contact support.', 'error');
    else showMessage(friendlyError(err), 'error');
    console.error('[auth]', err);
  } finally {
    setBusy(false);
  }
});

els.switchMode.addEventListener('click', () => setMode(mode === 'login' ? 'register' : 'login'));
els.showForgot.addEventListener('click', () => setMode('forgot'));

els.toggle.addEventListener('click', () => {
  const show = els.password.type === 'password';
  els.password.type = show ? 'text' : 'password';
  els.confirm.type = show ? 'text' : 'password';
  els.toggle.textContent = show ? 'Hide' : 'Show';
  els.toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});

// ---------- startup ----------
(async function init() {
  if (!sb) {
    showMessage('Not configured yet: set SUPABASE_URL and SUPABASE_ANON_KEY at the top of login.js.', 'error');
    return;
  }
  // Already signed in? Skip the form.
  const { data } = await sb.auth.getSession();
  if (data.session) window.location.href = AFTER_LOGIN_URL;
})();