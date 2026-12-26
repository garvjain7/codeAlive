/* ═══════════════════════════════════════════════════════════════
   CodeAlive — profile-actions.js
   Edit account · change password · export data · delete account.
   One dialog, four modes. Talks to /api/profile/*.
═══════════════════════════════════════════════════════════════ */

const $ = (id) => document.getElementById(id);
const overlay = $('acctOverlay');
const form = $('acctForm');
const errEl = $('acctError');
let lastFocus = null;

const field = (id, label, type = 'text', extra = '') =>
  `<div class="form-field"><label for="${id}">${label}</label><input id="${id}" name="${id}" type="${type}" ${extra} /></div>`;

const MODES = {
  edit: {
    title: 'Edit account',
    desc: 'Change the name or email you sign in with.',
    submit: 'Save changes',
    body: () => field('f-username', 'Username', 'text', 'autocomplete="username" required') +
                field('f-email', 'Email', 'email', 'autocomplete="email" required'),
    prefill: () => {
      $('f-username').value = $('usernameDisplay').dataset.value || $('usernameDisplay').textContent;
      $('f-email').value = $('emailMasked').dataset.value || '';
    },
    run: async () => request('PATCH', '/api/profile/account', {
      username: $('f-username').value, email: $('f-email').value,
    }),
    done: (r) => {
      $('usernameDisplay').textContent = r.username;
      $('usernameDisplay').dataset.value = r.username;
      $('avatarLarge').textContent = r.username.charAt(0).toUpperCase();
      $('emailMasked').dataset.value = r.email;
      $('emailMasked').textContent = mask(r.email);
      toast('Account updated');
    },
  },
  security: {
    title: 'Privacy & security',
    desc: 'Change your password. You will stay signed in on this device.',
    submit: 'Update password',
    body: () => field('f-cur', 'Current password', 'password', 'autocomplete="current-password" required') +
                field('f-new', 'New password (min 8 characters)', 'password', 'autocomplete="new-password" required') +
                field('f-new2', 'Retype new password', 'password', 'autocomplete="new-password" required'),
    validate: () => ($('f-new').value !== $('f-new2').value ? 'The new passwords do not match.' : ''),
    run: async () => request('POST', '/api/profile/password', {
      current_password: $('f-cur').value, new_password: $('f-new').value,
    }),
    done: () => toast('Password updated'),
  },
  delete: {
    title: 'Delete account',
    desc: 'This permanently deletes your account, snippets, files and bundles. Share links stop working. It cannot be undone.',
    submit: 'Delete everything',
    danger: true,
    body: () => field('f-pw', 'Your password', 'password', 'autocomplete="current-password" required') +
                field('f-confirm', 'Type DELETE to confirm', 'text', 'autocomplete="off" required'),
    validate: () => ($('f-confirm').value.trim() !== 'DELETE' ? 'Type DELETE (in capitals) to confirm.' : ''),
    run: async () => request('DELETE', '/api/profile/account', { password: $('f-pw').value }),
    done: () => { toast('Account deleted'); setTimeout(() => (location.href = '/'), 900); },
  },
};

let mode = null;

function mask(email) {
  const [u, d] = String(email).split('@');
  return d ? `${u.slice(0, 2)}${'*'.repeat(Math.max(1, u.length - 2))}@${d}` : email;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

async function request(method, url, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Something went wrong. Please try again.');
  return data;
}

function open(name) {
  mode = MODES[name];
  lastFocus = document.activeElement;
  $('acctTitle').textContent = mode.title;
  $('acctDesc').textContent = mode.desc;
  errEl.textContent = '';
  form.innerHTML = mode.body() +
    `<div class="acct-actions"><button type="button" class="btn-secondary" id="acctCancel">Cancel</button>` +
    `<button type="submit" class="btn-secondary ${mode.danger ? 'acct-danger' : 'acct-primary'}" id="acctSubmit">${mode.submit}</button></div>`;
  if (mode.prefill) mode.prefill();
  $('acctCancel').addEventListener('click', close);
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
  form.querySelector('input')?.focus();
}

function close() {
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
  lastFocus?.focus?.();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errEl.textContent = '';
  const bad = mode.validate ? mode.validate() : '';
  if (bad) { errEl.textContent = bad; return; }
  const btn = $('acctSubmit');
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Working…';
  try {
    const result = await mode.run();
    close();
    mode.done(result);
  } catch (err) {
    errEl.textContent = err.message;
    btn.disabled = false; btn.textContent = label;
  }
});

$('acctClose').addEventListener('click', close);
overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && overlay.classList.contains('open')) close(); });

$('btnEdit').addEventListener('click', () => open('edit'));
$('btnSecurity').addEventListener('click', () => open('security'));
$('btnDelete').addEventListener('click', () => open('delete'));
$('btnExport').addEventListener('click', () => {
  toast('Preparing your archive…');
  location.href = '/api/profile/export';
});

// profile.js masks the email for display; keep the real one for the edit form.
fetch('/api/profile/summary').then((r) => r.ok && r.json()).then((d) => {
  if (!d) return;
  $('usernameDisplay').dataset.value = d.user.username;
  $('emailMasked').dataset.value = d.user.email;
});
