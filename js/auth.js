/* Cancello di accesso lato client.
 *
 * ATTENZIONE: su un sito statico questo è un filtro di cortesia, non vera
 * sicurezza (il codice gira nel browser dell'utente). Per una protezione
 * reale su hosting condiviso usare Basic Auth via .htaccess (vedi README).
 *
 * Le credenziali non sono nel sorgente in chiaro: si confronta lo SHA-256 di
 * "utente|password|sale".
 */
(function () {
  // Modalità DEMO: su GitHub Pages è automatica; con ?demo=1 è solo una
  // RICHIESTA, che vale se l'admin l'ha abilitata sul server (data/portal.json,
  // interruttore nel pannello ⚙) — la conferma arriva da app.js dopo il fetch.
  window.CI_DEMO = /(^|\.)github\.io$/.test(location.hostname);
  window.CI_DEMO_REQUEST = new URLSearchParams(location.search).has('demo');

  // Tema colore scelto dall'utente: applicato subito per evitare lo "sfarfallio"
  const theme = localStorage.getItem('ci_theme');
  if (theme && theme !== 'rosso') document.documentElement.dataset.theme = theme;

  const SALT = 'concorsi-bridge-v1';
  // Un hash SHA-256 di "utente|password|sale" per ogni utente autorizzato.
  // role "admin" = può vedere e modificare le impostazioni API (⚙).
  const USERS = [
    { hash: '9bba3176029b5d937fa6eae77e167396a8d2ee081d91bcbaffcc7c0c59ac4d0a', role: 'user' },  // eda
    { hash: '3665d6ec55efa6a4037e361f0fb5d7af78e036afa3e6dba951bb3970fcef9398', role: 'user' },  // linda
    { hash: 'd3e2442d73aa0616f1b54cec377e418b31227f0b34793645faf2bfee0db07b5c', role: 'user' },  // mina
    { hash: 'e50888e9db3496644d2f50239a4375743abec1f82a683713c8c7567a26a12eb5', role: 'user' },  // cosimo
    { hash: 'b6d4cfa4f45b9b91a61d66d4e75b131382b9eab1666feb96f653bde2d8e872d1', role: 'user' },  // enel
    { hash: 'b1b45321035308185faad67d4d213a82da9dc190c4a265a5414782ac13e38681', role: 'user' },  // giuseppe
    { hash: '720b306aa4932acb4ed796ad41c532f0234d3481f02b0e9aa67e61ab9575e252', role: 'user' },  // alessio
    { hash: 'a0b582650fc98da7afa459f6bf4829fb8924c292806113c81e0a1cd324f739e2', role: 'admin' }, // davide
  ];
  const STORE_KEY = 'ci_auth_v1';

  function roleFor(h) {
    const u = USERS.find((u) => u.hash === h);
    return u ? u.role : null;
  }

  async function hash(user, pass) {
    const data = new TextEncoder().encode(`${user}|${pass}|${SALT}`);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function unlock(role) {
    window.CI_ROLE = role;
    document.documentElement.classList.remove('is-locked');
    document.documentElement.classList.toggle('is-admin', role === 'admin');
    const screen = document.getElementById('login-screen');
    if (screen) screen.remove();
    const out = document.getElementById('btn-logout');
    if (out) out.hidden = false;
  }

  function bind() {
    const form = document.getElementById('login-form');
    const errEl = document.getElementById('login-error');
    if (!form) return;

    // Demo: nessun login richiesto, si entra come utente semplice
    if (window.CI_DEMO) {
      unlock('user');
      const out = document.getElementById('btn-logout');
      if (out) out.hidden = true; // senza login il logout non ha senso
      return;
    }

    document.getElementById('btn-logout')?.addEventListener('click', () => {
      localStorage.removeItem(STORE_KEY);
      location.reload();
    });

    // già autenticato in questo browser?
    const storedRole = roleFor(localStorage.getItem(STORE_KEY));
    if (storedRole) { unlock(storedRole); return; }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const user = document.getElementById('login-user').value.trim().toLowerCase();
      const pass = document.getElementById('login-pass').value;
      const h = await hash(user, pass);
      const role = roleFor(h);
      if (role) {
        if (document.getElementById('login-remember').checked) {
          localStorage.setItem(STORE_KEY, h);
        }
        unlock(role);
      } else {
        errEl.hidden = false;
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
      }
    });
  }

  // Sblocco demo "differito": chiamato da app.js quando la richiesta ?demo=1
  // risulta approvata dall'interruttore admin sul server (data/portal.json)
  window.CI_UNLOCK_DEMO = function () {
    window.CI_DEMO = true;
    unlock('user');
    const out = document.getElementById('btn-logout');
    if (out) out.hidden = true;
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
