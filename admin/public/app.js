// Site admin UI. Plain JS, no build step. Talks to the worker's /api/*.

const $ = (sel, el = document) => el.querySelector(sel);
const app = $('#app');
const state = { me: null, siteUrl: '', pages: null, editor: null };

// ------------------------------------------------------------------ helpers

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // only used with constant strings
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'x-admin-request': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try {
    data = await res.json();
  } catch {}
  if (res.status === 401 && !path.startsWith('/login') && !path.startsWith('/password')) {
    state.me = null;
    showChrome();
    if (!location.hash.startsWith('#/login')) location.hash = '#/login';
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status}).`);
    err.status = res.status;
    throw err;
  }
  return data;
}

let toastTimer;
function toast(msg) {
  const t = $('.toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

const errorBox = (msg) => h('div', { class: 'notice notice--error', role: 'alert' }, msg);

function render(...nodes) {
  app.replaceChildren(...nodes);
  app.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function showChrome() {
  const bar = $('.topbar');
  bar.hidden = !state.me;
  document.querySelectorAll('[data-owner]').forEach((el) => (el.hidden = state.me?.role !== 'superuser'));
  const section = location.hash.split('/')[1] || 'pages';
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === section) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

const deepClone = (v) => JSON.parse(JSON.stringify(v));
const humanize = (key) =>
  LABELS[key] ??
  key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]/g, ' ')
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/\b(Seo|Url)\b/g, (m) => m.toUpperCase());

const LABELS = {
  seo: 'Search & sharing',
  lede: 'Intro paragraph',
  imageAlt: 'Image description (read aloud by screen readers)',
  href: 'Link (optional)',
  url: 'Link',
  link: 'Link (optional)',
  map: 'Map link',
  website: 'Website',
  eyebrow: 'Small heading above the title',
  buttonLabel: 'Button text',
  submitLabel: 'Submit button text',
  morePrefix: 'Paragraph before the quote',
  moreSuffix: 'Paragraph after the quote',
  cardImage: 'Card image',
  footerImage: 'Image at the bottom of the page',
  start: 'Starts',
  end: 'Ends (optional)',
  id: 'Anchor (used in links like /programs/#anchor)',
  notFound: '“Page not found” page',
  keywords: 'Extra search words (not shown)',
  sections: 'Article body',
  people: 'People',
  points: 'Bullet points',
  list: 'Bullet list',
  listIntro: 'Text before the bullet list',
  outro: 'Text after the bullet list',
  paragraphs: 'Paragraphs',
  taglineLine1: 'Tagline, line 1',
  taglineLine2: 'Tagline, line 2',
};
const HINTS = {
  title: null,
  description: 'Shown by Google and in link previews. Leave empty to use the site-wide description.',
  keywords: 'Words people might search for on the Insights page.',
  id: 'Lowercase letters and dashes only.',
};

const IMAGE_KEY = /(image|photo|logo|icon|poster|emblem|background)s?$/i;
const isImageKey = (k) => IMAGE_KEY.test(k) && !/alt$/i.test(k);
const OPTIONAL_IMAGES = new Set(['logo', 'emblem', 'footerImage', 'sections.image']);
const LONG_KEY = /(text|intro|bio|blurb|summary|lede|quote|description|outro|more|paragraphs|points|guidelines|credits|list$)/i;
const URL_KEY = /^(href|url|link|website|map)$/;
const FORMAT_HINT = 'Formatting: **bold**, *italic*, [link text](https://example.org)';

// ------------------------------------------------------------------ images

const imgSrcs = (name) => {
  if (name.startsWith('upload:')) return [state.editor?.uploads.get(name.slice(7))?.preview].filter(Boolean);
  const site = state.siteUrl;
  return [
    ...(site ? [`${site}/images/thumbs/${name}`, `${site}/images/${name}`] : []),
    `/api/image?name=${encodeURIComponent(name)}`,
  ];
};

function imageEl(name, cls = 'thumb', alt = '') {
  const srcs = imgSrcs(name);
  const img = h('img', { class: cls, alt, loading: 'lazy', decoding: 'async' });
  let i = 0;
  img.addEventListener('error', () => {
    if (++i < srcs.length) img.src = srcs[i];
  });
  img.src = srcs[0] || '';
  return img;
}

function blobToB64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

async function encode(bitmap, maxW, maxH, type, quality) {
  const scale = Math.min(1, maxW / bitmap.width, maxH / bitmap.height);
  const w = Math.round(bitmap.width * scale);
  const hgt = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = hgt;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, hgt);
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Resizes a picked file to a 2400px web version plus an 800px thumbnail. Re-encoding also drops photo metadata such as GPS location. */
async function prepareUpload(file) {
  if (!/^image\/(jpeg|png|webp|gif|avif|heic|heif)$/.test(file.type) && !/\.(jpe?g|png|webp|gif|avif|heic)$/i.test(file.name))
    throw new Error('Choose a JPEG, PNG, WebP or GIF image.');
  if (file.size > 40 * 1024 * 1024) throw new Error('That image is over 40 MB. Choose a smaller one.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This browser can’t read that image. Try a JPEG or PNG.');
  }
  const alpha = /png|webp|gif/.test(file.type);
  let type = alpha ? 'image/webp' : 'image/jpeg';
  let full = await encode(bitmap, 2400, 2400, type, 0.85);
  if (full.type !== type) {
    type = 'image/png'; // browsers without WebP encoding
    full = await encode(bitmap, 2400, 2400, type);
  }
  const thumb = bitmap.width > 800 ? await encode(bitmap, 800, 10000, type, 0.82) : null;
  if (full.size > 10 * 1024 * 1024) throw new Error('That image is still over 10 MB after resizing. Try a smaller one.');
  return {
    id: crypto.randomUUID(),
    name: file.name,
    full: await blobToB64(full),
    thumb: thumb ? await blobToB64(thumb) : null,
    preview: URL.createObjectURL(full),
    size: full.size,
  };
}

let libraryCache = null;
function openLibrary() {
  return new Promise((resolve) => {
    const list = h('ul', { class: 'library' }, h('li', { class: 'muted' }, 'Loading images…'));
    const search = h('input', { type: 'text', placeholder: 'Filter by file name', 'aria-label': 'Filter images' });
    const dlg = h(
      'dialog',
      { 'aria-label': 'Choose an image' },
      h('div', { class: 'modal__head' }, h('h2', {}, 'Choose an image'), h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancel')),
      h('div', { class: 'modal__body' }, h('div', { class: 'field' }, search), list)
    );
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(dlg.returnValue || null);
    });
    document.body.append(dlg);
    dlg.showModal();
    const draw = (images) => {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren(
        ...images
          .filter((n) => !q || n.toLowerCase().includes(q))
          .map((name) =>
            h('li', {}, h('button', { type: 'button', onclick: () => dlg.close(name), title: name }, imageEl(name, '', ''), h('span', {}, name)))
          )
      );
    };
    (libraryCache ? Promise.resolve(libraryCache) : api('GET', '/images').then((d) => (libraryCache = d.images)))
      .then((images) => {
        draw(images);
        search.addEventListener('input', () => draw(images));
      })
      .catch((e) => list.replaceChildren(errorBox(e.message)));
  });
}

function pickFile() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/*' });
    input.addEventListener('change', () => resolve(input.files[0] || null));
    input.click();
  });
}

async function uploadInto(onDone, btn) {
  const file = await pickFile();
  if (!file) return;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Preparing…';
  try {
    const up = await prepareUpload(file);
    state.editor.uploads.set(up.id, up);
    onDone(`upload:${up.id}`);
  } catch (e) {
    alert(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

// ------------------------------------------------------------------ events: Pacific time <-> datetime-local

const TZ = 'America/Los_Angeles';
function isoToLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
function localInputToIso(value) {
  if (!value) return '';
  const guess = new Date(`${value}:00Z`);
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' })
    .formatToParts(new Date(guess.getTime() + 8 * 3600e3))
    .find((x) => x.type === 'timeZoneName').value; // e.g. "GMT-8"
  const m = name.match(/GMT([+-])(\d+)(?::(\d+))?/);
  const off = m ? `${m[1]}${m[2].padStart(2, '0')}:${(m[3] || '00').padStart(2, '0')}` : '-08:00';
  return `${value}:00${off}`;
}

// ------------------------------------------------------------------ editor form

const getAt = (obj, path) => path.reduce((o, k) => (o == null ? o : o[k]), obj);
function setAt(obj, path, value) {
  const last = path[path.length - 1];
  getAt(obj, path.slice(0, -1))[last] = value;
}
const pathKey = (path) => path.join('.');
const schemaKey = (path) => path.filter((k) => typeof k === 'string').join('.');

function blankLike(v) {
  if (Array.isArray(v)) return [];
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankLike(x)]));
  if (typeof v === 'number') return 0;
  if (typeof v === 'boolean') return false;
  return '';
}

function markChanged(wrapper, path) {
  const ed = state.editor;
  const now = JSON.stringify(getAt(ed.draft, path));
  const was = JSON.stringify(getAt(ed.original, path));
  wrapper.classList.toggle('is-changed', now !== was);
  updateSaveBar();
}

function stringField(path, key, { label = humanize(key), compact = false } = {}) {
  const ed = state.editor;
  const value = getAt(ed.draft, path) ?? '';
  const id = `f-${pathKey(path).replace(/[^\w-]/g, '_')}`;
  const wrap = h('div', { class: 'field' });
  const parentKey = path.length > 1 ? path[path.length - 2] : '';

  if (isImageKey(key) || (typeof key === 'number' && isImageKey(String(parentKey)))) {
    return imageField(path, key, label);
  }

  let input;
  if (ed.page.id === 'events' && (key === 'start' || key === 'end')) {
    input = h('input', { type: 'datetime-local', id, value: isoToLocalInput(value) });
    input.addEventListener('input', () => {
      setAt(ed.draft, path, localInputToIso(input.value));
      markChanged(wrap, path);
    });
    wrap.append(h('label', { for: id }, label), input, h('div', { class: 'hint' }, 'Pacific time.'));
    markChanged(wrap, path);
    return wrap;
  }

  const long = typeof key === 'number' ? LONG_KEY.test(String(parentKey)) || value.length > 70 : LONG_KEY.test(key) || value.length > 70;
  if (long) {
    input = h('textarea', { id, rows: Math.min(14, Math.max(compact ? 2 : 3, Math.ceil(value.length / 85))) });
    input.value = value;
  } else {
    input = h('input', { type: 'text', id, value, inputmode: URL_KEY.test(key) ? 'url' : undefined, spellcheck: URL_KEY.test(key) ? 'false' : undefined });
  }
  input.addEventListener('input', () => {
    setAt(ed.draft, path, input.value);
    markChanged(wrap, path);
  });
  if (!compact) wrap.append(h('label', { for: id }, label));
  else input.setAttribute('aria-label', label);
  wrap.append(input);
  const hint = HINTS[key] !== undefined ? HINTS[key] : long ? FORMAT_HINT : URL_KEY.test(key) ? 'Full address, starting with https://' : null;
  if (hint && !compact) wrap.append(h('div', { class: 'hint' }, hint));
  markChanged(wrap, path);
  return wrap;
}

function imageField(path, key, label) {
  const ed = state.editor;
  const wrap = h('div', { class: 'field' });
  const draw = () => {
    const value = getAt(ed.draft, path) || '';
    const optional = OPTIONAL_IMAGES.has(String(key)) || OPTIONAL_IMAGES.has(schemaKey(path).split('.').slice(-2).join('.'));
    const set = (v) => {
      setAt(ed.draft, path, v);
      draw();
    };
    const uploadBtn = h('button', { type: 'button', class: 'btn btn--sm', onclick: (e) => uploadInto(set, e.currentTarget) }, 'Upload new');
    wrap.replaceChildren(
      h('label', {}, label),
      h(
        'div',
        { class: 'imgfield' },
        value ? imageEl(value, 'imgfield__preview') : h('div', { class: 'imgfield__empty' }, 'No image'),
        h(
          'div',
          { class: 'imgfield__meta' },
          h('div', { class: 'imgfield__name' }, value.startsWith('upload:') ? [h('span', { class: 'badge badge--new' }, 'New upload'), ' ', ed.uploads.get(value.slice(7))?.name] : value || ''),
          h(
            'div',
            { class: 'imgfield__btns' },
            uploadBtn,
            h('button', { type: 'button', class: 'btn btn--sm', onclick: async () => { const n = await openLibrary(); if (n) set(n); } }, 'Choose existing'),
            optional && value ? h('button', { type: 'button', class: 'btn btn--sm btn--danger', onclick: () => set('') }, 'Remove') : null
          )
        )
      )
    );
    markChanged(wrap, path);
  };
  draw();
  return wrap;
}

function rowTools(arrPath, i, len, redraw) {
  const ed = state.editor;
  const arr = () => getAt(ed.draft, arrPath);
  const move = (d) => {
    const a = arr();
    [a[i], a[i + d]] = [a[i + d], a[i]];
    redraw();
  };
  return h(
    'div',
    { class: 'row-tools' },
    h('button', { type: 'button', class: 'icon-btn', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: (e) => { e.preventDefault(); move(-1); } }, '↑'),
    h('button', { type: 'button', class: 'icon-btn', title: 'Move down', 'aria-label': 'Move down', disabled: i === len - 1, onclick: (e) => { e.preventDefault(); move(1); } }, '↓'),
    h(
      'button',
      {
        type: 'button',
        class: 'icon-btn',
        title: 'Remove',
        'aria-label': 'Remove',
        onclick: (e) => {
          e.preventDefault();
          if (typeof arr()[i] === 'object' && !confirm('Remove this item? You can still discard all changes before saving.')) return;
          arr().splice(i, 1);
          redraw();
        },
      },
      '✕'
    )
  );
}

function itemTitle(item, i, key) {
  const t = item && typeof item === 'object' ? item.title || item.name || item.label || '' : '';
  return t ? t : `${humanize(String(key)).replace(/s$/, '')} ${i + 1}`;
}

function listField(path, key) {
  const ed = state.editor;
  const wrap = h('div', { class: 'list field' });
  const draw = () => {
    const arr = getAt(ed.draft, path);
    const origArr = getAt(ed.original, path);
    const model = origArr?.[0] ?? arr[0] ?? ed.templates[key];
    const isObj = model && typeof model === 'object';
    const isImg = !isObj && isImageKey(String(key));
    const label = humanize(String(key));
    const children = [];

    if (isImg) {
      children.push(
        h('ul', { class: 'gallery-grid' },
          arr.map((name, i) => h('li', {}, imageEl(name), rowTools(path, i, arr.length, draw)))
        ),
        h('div', { class: 'imgfield__btns' },
          h('button', { type: 'button', class: 'btn btn--sm', onclick: (e) => uploadInto((v) => { arr.push(v); draw(); }, e.currentTarget) }, '+ Upload photo'),
          h('button', { type: 'button', class: 'btn btn--sm', onclick: async () => { const n = await openLibrary(); if (n) { arr.push(n); draw(); } } }, '+ Add existing photo')
        )
      );
    } else if (isObj) {
      children.push(
        h('ul', { class: 'list__items' },
          arr.map((item, i) => {
            const det = h('details', { class: 'item', open: ed.openItems.has(pathKey([...path, i])) });
            det.addEventListener('toggle', () => (det.open ? ed.openItems.add(pathKey([...path, i])) : ed.openItems.delete(pathKey([...path, i]))));
            det.append(
              h('summary', {}, h('span', { class: 'item__title' }, h('span', { class: 'chev', 'aria-hidden': 'true' }, '▸'), h('span', {}, itemTitle(item, i, key))), rowTools(path, i, arr.length, draw)),
              h('div', { class: 'item__body' }, objectFields([...path, i]))
            );
            return h('li', {}, det);
          })
        ),
        h('button', {
          type: 'button',
          class: 'btn btn--sm',
          onclick: () => {
            arr.push(blankLike(model));
            ed.openItems.add(pathKey([...path, arr.length - 1]));
            draw();
          },
        }, `+ Add ${label.toLowerCase().replace(/s$/, '')}`)
      );
    } else {
      children.push(
        h('ul', { class: 'list__items' },
          arr.map((_, i) => h('li', { class: 'list__row' }, stringField([...path, i], i, { label: `${label} ${i + 1}`, compact: true }), rowTools(path, i, arr.length, draw)))
        ),
        h('button', { type: 'button', class: 'btn btn--sm', onclick: () => { arr.push(''); draw(); } }, `+ Add ${label.toLowerCase().includes('paragraph') ? 'paragraph' : 'item'}`)
      );
      if (LONG_KEY.test(String(key))) children.push(h('div', { class: 'hint' }, FORMAT_HINT));
    }
    wrap.replaceChildren(h('fieldset', {}, h('legend', { class: 'list__legend' }, label), ...children));
    markChanged(wrap, path);
  };
  draw();
  return wrap;
}

function objectFields(path) {
  const obj = getAt(state.editor.draft, path);
  return Object.keys(obj).map((k) => field([...path, k], k));
}

function field(path, key) {
  const v = getAt(state.editor.draft, path);
  if (Array.isArray(v)) return listField(path, key);
  if (v && typeof v === 'object') {
    return h('fieldset', { class: 'group' }, h('legend', {}, humanize(key)), objectFields(path));
  }
  return stringField(path, key);
}

// ------------------------------------------------------------------ views

async function viewLogin() {
  const err = h('div');
  const email = h('input', { type: 'email', id: 'email', autocomplete: 'username', required: true });
  const pw = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Sign in');
  render(
    h('div', { class: 'auth' },
      h('div', { class: 'card' },
        h('h1', {}, 'Site admin'),
        h('p', { class: 'muted' }, 'Renascence Project'),
        err,
        h('form', {
          onsubmit: async (e) => {
            e.preventDefault();
            btn.disabled = true;
            err.replaceChildren();
            try {
              const { user } = await api('POST', '/login', { email: email.value, password: pw.value });
              state.me = user;
              location.hash = '#/pages';
            } catch (e) {
              err.replaceChildren(errorBox(e.message));
              pw.value = '';
            } finally {
              btn.disabled = false;
            }
          },
        },
          h('div', { class: 'field' }, h('label', { for: 'email' }, 'Email'), email),
          h('div', { class: 'field' }, h('label', { for: 'pw' }, 'Password'), pw),
          btn
        ),
        h('p', { class: 'hint mt' }, 'Forgot your password? Ask the site owner for a new sign-in link.')
      )
    )
  );
  email.focus();
}

async function viewSetPassword(params) {
  const token = params.get('token') || '';
  let info;
  try {
    info = await api('GET', `/token?token=${encodeURIComponent(token)}`);
  } catch (e) {
    return render(h('div', { class: 'auth' }, h('div', { class: 'card' }, h('h1', {}, 'Link not valid'), errorBox(e.message), h('a', { href: '#/login' }, 'Go to sign in'))));
  }
  const err = h('div');
  const name = h('input', { type: 'text', id: 'name', autocomplete: 'name', value: info.name || '' });
  const pw = h('input', { type: 'password', id: 'pw', autocomplete: 'new-password', required: true, minLength: info.minLength });
  const pw2 = h('input', { type: 'password', id: 'pw2', autocomplete: 'new-password', required: true });
  const btn = h('button', { class: 'btn btn--primary', type: 'submit' }, info.purpose === 'invite' ? 'Create account' : 'Set new password');
  render(
    h('div', { class: 'auth' },
      h('div', { class: 'card' },
        h('h1', {}, info.purpose === 'invite' ? 'Welcome' : 'Reset password'),
        h('p', { class: 'muted' }, `Choose a password for ${info.email}.`),
        err,
        h('form', {
          onsubmit: async (e) => {
            e.preventDefault();
            err.replaceChildren();
            if (pw.value !== pw2.value) return err.replaceChildren(errorBox('The two passwords don’t match.'));
            btn.disabled = true;
            try {
              const { user } = await api('POST', '/password', { token, password: pw.value, name: name.value });
              state.me = user;
              history.replaceState(null, '', '#/pages');
              route();
            } catch (e) {
              err.replaceChildren(errorBox(e.message));
            } finally {
              btn.disabled = false;
            }
          },
        },
          h('input', { type: 'email', value: info.email, autocomplete: 'username', hidden: true, readOnly: true }),
          h('div', { class: 'field' }, h('label', { for: 'name' }, 'Your name'), name),
          h('div', { class: 'field' }, h('label', { for: 'pw' }, 'New password'), pw, h('div', { class: 'hint' }, `At least ${info.minLength} characters. A short sentence works well.`)),
          h('div', { class: 'field' }, h('label', { for: 'pw2' }, 'Type it again'), pw2),
          btn
        )
      )
    )
  );
}

async function loadPages() {
  if (!state.pages) {
    const d = await api('GET', '/pages');
    state.pages = d.pages;
    state.siteUrl = d.siteUrl;
  }
  return state.pages;
}

async function viewPages() {
  const pages = await loadPages();
  render(
    h('div', { class: 'page-head' },
      h('div', {}, h('h1', {}, 'Pages'), h('p', { class: 'muted' }, 'Pick a page to change its text and images. Saved changes go live on the site in about two minutes.'))
    ),
    h('ul', { class: 'page-grid' },
      pages.map((p) =>
        h('li', { class: 'page-tile' },
          h('a', { class: 'title', href: `#/edit/${p.id}` }, p.title),
          h('a', { class: 'small', href: state.siteUrl + p.url, target: '_blank', rel: 'noopener' }, 'View ↗')
        )
      )
    )
  );
}

function updateSaveBar() {
  const ed = state.editor;
  if (!ed?.bar) return;
  const dirty = isDirty();
  ed.bar.status.textContent = ed.saving ? 'Saving…' : dirty ? 'You have unsaved changes.' : 'No unsaved changes.';
  ed.bar.save.disabled = !dirty || ed.saving;
  ed.bar.discard.disabled = !dirty || ed.saving;
}
const isDirty = () => !!state.editor && JSON.stringify(state.editor.draft) !== JSON.stringify(state.editor.original);

async function viewEdit(id) {
  await loadPages();
  render(h('p', { class: 'muted' }, 'Loading…'));
  const data = await api('GET', `/pages/${id}`);
  state.editor = {
    page: data,
    original: data.content,
    draft: deepClone(data.content),
    sha: data.sha,
    templates: data.templates || {},
    uploads: new Map(),
    openItems: new Set(),
    saving: false,
  };
  drawEditor();
}

function drawEditor(message) {
  const ed = state.editor;
  const status = h('span', { class: 'muted small' });
  const save = h('button', { type: 'button', class: 'btn btn--primary', onclick: savePage }, 'Save & publish');
  const discard = h('button', {
    type: 'button',
    class: 'btn',
    onclick: () => {
      if (!confirm('Throw away all unsaved changes on this page?')) return;
      ed.draft = deepClone(ed.original);
      ed.uploads.clear();
      drawEditor();
    },
  }, 'Discard changes');
  ed.bar = { status, save, discard };

  const sections = Object.keys(ed.draft).map((k) => {
    const v = ed.draft[k];
    const body = v && typeof v === 'object' && !Array.isArray(v) ? objectFields([k]) : [field([k], k)];
    return h('fieldset', { class: 'card section' }, h('legend', {}, humanize(k)), body);
  });

  render(
    h('div', { class: 'page-head' },
      h('div', {}, h('a', { href: '#/pages', class: 'small' }, '← All pages'), h('h1', {}, ed.page.title)),
      h('div', { class: 'row-tools' },
        h('a', { class: 'btn', href: `#/activity?page=${encodeURIComponent(ed.page.id)}` }, 'History'),
        h('a', { class: 'btn', href: state.siteUrl + ed.page.url, target: '_blank', rel: 'noopener' }, 'View live page ↗')
      )
    ),
    h('div', { 'data-message': '' }, message || null),
    ...sections,
    h('div', { class: 'savebar' }, h('div', { class: 'savebar__inner' }, status, h('div', { class: 'savebar__btns' }, discard, save)))
  );
  updateSaveBar();
}

async function savePage() {
  const ed = state.editor;
  ed.saving = true;
  updateSaveBar();
  const used = new Set(JSON.stringify(ed.draft).match(/upload:[\w-]+/g) || []);
  const uploads = [...ed.uploads.values()].filter((u) => used.has(`upload:${u.id}`)).map(({ id, name, full, thumb }) => ({ id, name, full, thumb }));
  try {
    const res = await api('PUT', `/pages/${ed.page.id}`, { content: ed.draft, sha: ed.sha, uploads });
    ed.saving = false;
    if (res.unchanged) return drawEditor(h('div', { class: 'notice notice--info' }, 'Nothing had changed, so nothing was published.'));
    ed.original = res.content;
    ed.draft = deepClone(res.content);
    ed.sha = res.sha;
    ed.uploads.clear();
    libraryCache = null;
    const note = h('div', { class: 'notice notice--ok', role: 'status' });
    drawEditor(note);
    watchDeploy(note, res.commit);
    toast('Saved');
  } catch (e) {
    ed.saving = false;
    updateSaveBar();
    const box = $('[data-message]');
    box.replaceChildren(errorBox(e.message));
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

async function watchDeploy(note, commit) {
  const say = (text, link) =>
    note.replaceChildren(text, link ? [' ', h('a', { href: link, target: '_blank', rel: 'noopener' }, 'Details ↗')] : []);
  say('Saved. Publishing to the live site — this usually takes about two minutes.');
  const started = Date.now();
  while (note.isConnected && Date.now() - started < 10 * 60 * 1000) {
    await new Promise((r) => setTimeout(r, 15000));
    if (!note.isConnected) return;
    let s;
    try {
      s = await api('GET', `/deploy-status?sha=${encodeURIComponent(commit.sha)}`);
    } catch {
      continue;
    }
    if (s.status === 'local') return say('Saved locally (development mode — nothing was published).');
    if (s.status === 'live') return say('Your changes are live on the site.');
    if (s.status === 'failed') {
      note.className = 'notice notice--error';
      return say('Saved, but publishing the site failed. Your change is safe; the site owner can check the build.', s.url);
    }
  }
}

// --- accounts (owner only)

function linkDialog(title, link, days, email) {
  const input = h('input', { type: 'text', value: link, readOnly: true, 'aria-label': 'Sign-in link' });
  const dlg = h('dialog', { 'aria-label': title },
    h('div', { class: 'modal__head' }, h('h2', {}, title), h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Done')),
    h('div', { class: 'modal__body' },
      h('p', {}, `Send this link to ${email} yourself (email or text). It works once and expires in ${days === 1 ? '24 hours' : `${days} days`}. They'll use it to choose their password.`),
      h('div', { class: 'copyrow' }, input, h('button', {
        type: 'button',
        class: 'btn btn--primary',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(link);
            toast('Link copied');
          } catch {
            input.select();
          }
        },
      }, 'Copy')),
      h('p', { class: 'hint' }, 'Anyone with this link can set the password, so only send it to them.')
    )
  );
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  input.select();
}

async function viewUsers() {
  if (state.me.role !== 'superuser') return render(errorBox('Only the site owner can manage accounts.'));
  const { users } = await api('GET', '/users');
  const err = h('div');
  const email = h('input', { type: 'email', id: 'new-email', required: true, autocomplete: 'off' });
  const name = h('input', { type: 'text', id: 'new-name', autocomplete: 'off' });
  const act = async (fn) => {
    try {
      await fn();
    } catch (e) {
      alert(e.message);
    }
  };
  const statusBadge = (u) =>
    u.status === 'active' ? h('span', { class: 'badge badge--ok' }, 'Active') : u.status === 'invited' ? h('span', { class: 'badge badge--new' }, 'Invite sent') : h('span', { class: 'badge badge--off' }, 'Turned off');

  render(
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Accounts'), h('p', { class: 'muted' }, 'Admins can edit every page’s text and images. Only you can see the activity log and manage accounts.'))),
    h('div', { class: 'card' },
      h('h2', {}, 'Add an admin'),
      err,
      h('form', {
        class: 'filters',
        onsubmit: async (e) => {
          e.preventDefault();
          err.replaceChildren();
          try {
            const res = await api('POST', '/users', { email: email.value, name: name.value });
            linkDialog('Account created', res.link, res.expiresInDays, res.user.email);
            viewUsers();
          } catch (e) {
            err.replaceChildren(errorBox(e.message));
          }
        },
      },
        h('div', { class: 'field' }, h('label', { for: 'new-email' }, 'Email'), email),
        h('div', { class: 'field' }, h('label', { for: 'new-name' }, 'Name (optional)'), name),
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Create account')
      )
    ),
    h('div', { class: 'card table-wrap' },
      h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Person'), h('th', {}, 'Role'), h('th', {}, 'Status'), h('th', {}, 'Last sign-in'), h('th', {}, ''))),
        h('tbody', {},
          users.map((u) =>
            h('tr', {},
              h('td', {}, h('div', {}, u.name || '—'), h('div', { class: 'muted small' }, u.email)),
              h('td', {}, u.role === 'superuser' ? 'Owner' : 'Admin'),
              h('td', {}, statusBadge(u)),
              h('td', { class: 'small' }, fmtDate(u.lastLoginAt)),
              h('td', {},
                u.role === 'superuser'
                  ? h('span', { class: 'muted small' }, 'You')
                  : h('div', { class: 'row-tools' },
                      u.status !== 'disabled' &&
                        h('button', { type: 'button', class: 'btn btn--sm', onclick: () => act(async () => {
                          const r = await api('POST', `/users/${u.id}/link`);
                          linkDialog(u.status === 'invited' ? 'New invite link' : 'Password reset link', r.link, r.expiresInDays, u.email);
                          viewUsers();
                        }) }, u.status === 'invited' ? 'New invite link' : 'Reset password'),
                      h('button', { type: 'button', class: 'btn btn--sm', onclick: () => act(async () => {
                        if (u.status !== 'disabled' && !confirm(`Turn off ${u.email}? They'll be signed out and can't sign in until you turn the account back on.`)) return;
                        await api('PATCH', `/users/${u.id}`, { status: u.status === 'disabled' ? 'enabled' : 'disabled' });
                        viewUsers();
                      }) }, u.status === 'disabled' ? 'Turn on' : 'Turn off'),
                      h('button', { type: 'button', class: 'btn btn--sm btn--danger', onclick: () => act(async () => {
                        if (!confirm(`Delete the account for ${u.email}? This can't be undone. Their past activity stays in the log.`)) return;
                        await api('DELETE', `/users/${u.id}`);
                        viewUsers();
                      }) }, 'Delete')
                    )
              )
            )
          )
        )
      )
    )
  );
}

// --- activity log (owner only)

const ACTIONS = {
  login: 'Signed in',
  login_failed: 'Failed sign-in',
  logout: 'Signed out',
  content_updated: 'Edited a page',
  content_reverted: 'Reverted a change',
  account_activated: 'Set up their account',
  password_reset: 'Reset their password',
  password_changed: 'Changed their password',
  password_change_failed: 'Wrong current password',
  user_created: 'Added an admin',
  user_disabled: 'Turned off an account',
  user_enabled: 'Turned on an account',
  user_deleted: 'Deleted an account',
  user_renamed: 'Renamed an account',
  invite_link_created: 'Made a new invite link',
  password_reset_link_created: 'Made a password reset link',
  owner_link_created: 'Owner link made from the command line',
};

function browserName(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : '';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : '';
  return [b, os].filter(Boolean).join(' on ');
}

const prettyPath = (p) =>
  p
    .split('.')
    .map((k) => (/^\d+$/.test(k) ? `#${Number(k) + 1}` : humanize(k)))
    .join(' › ');

function changeList(changes, more, fromLabel = null) {
  return h('ul', { class: 'log-changes' },
    (changes || []).map((c) =>
      h('li', {}, h('div', { class: 'muted small' }, prettyPath(c.path)), h('del', {}, c.from), ' → ', h('ins', {}, c.to))
    ),
    more ? h('li', { class: 'muted' }, `…and ${more} more`) : null
  );
}

const isPageChange = (it) => it.action === 'content_updated' || it.action === 'content_reverted';

async function openRevert(it, onDone) {
  const body = h('div', { class: 'modal__body' }, h('p', { class: 'muted' }, 'Checking what would change…'));
  const dlg = h('dialog', { 'aria-label': 'Revert this change' },
    h('div', { class: 'modal__head' }, h('h2', {}, 'Revert this change?'), h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancel')),
    body
  );
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  let plan;
  try {
    plan = await api('GET', `/activity/${it.id}/revert`);
  } catch (e) {
    return body.replaceChildren(errorBox(e.message));
  }
  const who = plan.by || 'someone';
  if (!plan.changes.length) {
    return body.replaceChildren(
      h('div', { class: 'notice notice--info' },
        plan.conflicts.length && !plan.alreadyReverted
          ? `Everything ${who} changed here has been edited again since, so there's nothing left to revert. Edit the ${plan.page.title} page directly instead.`
          : 'This change has already been undone.')
    );
  }
  const err = h('div');
  const go = h('button', { type: 'button', class: 'btn btn--primary' }, 'Revert & publish');
  go.addEventListener('click', async () => {
    go.disabled = true;
    go.textContent = 'Reverting…';
    try {
      const res = await api('POST', `/activity/${it.id}/revert`, { sha: plan.sha });
      dlg.close();
      toast(res.commit.url ? 'Reverted. The live site updates in about two minutes.' : 'Reverted.');
      onDone();
    } catch (e) {
      err.replaceChildren(errorBox(e.message));
      go.disabled = false;
      go.textContent = 'Revert & publish';
    }
  });
  body.replaceChildren(...[
    h('p', {}, `This puts back what the ${plan.page.title} page said before ${who}'s change on ${fmtDate(plan.at)}. It's saved as a new change, so it can be reverted too.`),
    h('h3', { class: 'small' }, 'What will change on the page now'),
    changeList(plan.changes),
    plan.conflicts.length
      ? h('div', { class: 'notice notice--info mt' },
          h('strong', {}, 'Left as they are: '),
          plan.conflicts.map(prettyPath).join('; '),
          '. These were edited again after this change, so reverting them would undo someone’s later work.')
      : null,
    err,
    h('div', { class: 'savebar__btns mt' }, go)
  ].filter(Boolean));
}

function logItem(it, refresh) {
  const d = it.details || {};
  const parts = [];
  if (isPageChange(it)) {
    const n = (d.changes?.length || 0) + (d.moreChanges || 0);
    if (it.action === 'content_reverted' && d.revertOfUser)
      parts.push(h('div', { class: 'small' }, `Undid ${d.revertOfUser}'s change from ${fmtDate(d.revertOfAt)}`));
    parts.push(
      h('details', {},
        h('summary', {}, `${n} change${n === 1 ? '' : 's'}${d.images?.length ? `, ${d.images.length} new image${d.images.length === 1 ? '' : 's'}` : ''}`),
        changeList(d.changes, d.moreChanges),
        d.skipped?.length ? h('p', { class: 'small muted' }, `Left alone (edited again later): ${d.skipped.map(prettyPath).join('; ')}`) : null,
        d.commitUrl ? h('p', { class: 'small' }, h('a', { href: d.commitUrl, target: '_blank', rel: 'noopener' }, 'View on GitHub ↗')) : null
      )
    );
    parts.push(
      h('div', { class: 'row-tools mt-sm' },
        it.revertedBy
          ? h('span', { class: 'badge' }, 'Reverted')
          : h('button', { type: 'button', class: 'btn btn--sm', onclick: () => openRevert(it, refresh) }, 'Revert this change'),
        d.page ? h('a', { class: 'btn btn--sm', href: `#/activity?page=${encodeURIComponent(d.page)}` }, 'Page history') : null
      )
    );
  }
  if (it.action === 'login_failed' && d.reason) parts.push(h('div', { class: 'small muted' }, `Reason: ${d.reason}`));
  if (it.action === 'user_renamed') parts.push(h('div', { class: 'small muted' }, `${d.from || '—'} → ${d.to || '—'}`));
  const net = [it.ip, browserName(it.userAgent)].filter(Boolean).join(' · ');
  return h('li', { class: 'log-item' },
    h('div', { class: 'log-item__top' },
      h('span', { class: 'log-item__what' }, ACTIONS[it.action] || it.action),
      it.target && it.target !== it.userEmail ? h('span', {}, it.target) : null,
      h('span', { class: 'muted small' }, `${it.userEmail || 'unknown'} · ${fmtDate(it.at)}`)
    ),
    net ? h('div', { class: 'muted small' }, net) : null,
    parts
  );
}

async function viewActivity(params) {
  const owner = state.me.role === 'superuser';
  const user = params.get('user') || '';
  const action = params.get('action') || '';
  const page = params.get('page') || '';
  const filters = { ...(user && { user }), ...(action && { action }), ...(page && { page }) };
  const q = new URLSearchParams(filters);
  const first = await api('GET', `/activity?${q}`);
  const refresh = () => viewActivity(params);
  const list = h('ul', { class: 'plain-list' }, first.items.map((it) => logItem(it, refresh)));
  const more = h('button', { type: 'button', class: 'btn', hidden: !first.more });
  more.textContent = 'Load older';
  let last = first.items.at(-1)?.id;
  more.addEventListener('click', async () => {
    more.disabled = true;
    const next = await api('GET', `/activity?${q}&before=${last}`);
    list.append(...next.items.map((it) => logItem(it, refresh)));
    last = next.items.at(-1)?.id;
    more.hidden = !next.more;
    more.disabled = false;
  });
  const go = (k, v) => {
    const p = new URLSearchParams(filters);
    v ? p.set(k, v) : p.delete(k);
    location.hash = `#/activity${p.size ? `?${p}` : ''}`;
  };
  const pages = await loadPages();
  const userSel = h('select', { id: 'f-user', onchange: (e) => go('user', e.target.value) },
    h('option', { value: '' }, 'Everyone'),
    first.people.map((p) => h('option', { value: p, selected: p === user }, p))
  );
  const actionSel = h('select', { id: 'f-action', onchange: (e) => go('action', e.target.value) },
    h('option', { value: '' }, 'All activity'),
    Object.entries(ACTIONS).map(([k, v]) => h('option', { value: k, selected: k === action }, v))
  );
  const pageSel = h('select', { id: 'f-page', onchange: (e) => go('page', e.target.value) },
    h('option', { value: '' }, 'All pages'),
    pages.map((p) => h('option', { value: p.id, selected: p.id === page }, p.title))
  );
  render(
    h('div', { class: 'page-head' },
      h('div', {},
        h('h1', {}, 'Activity log'),
        h('p', { class: 'muted' },
          owner
            ? 'Every sign-in, edit and account change in the admin. Admins can see this log too, but only you see IP addresses and browsers.'
            : 'Who changed what, and when. Use “Revert this change” to undo an edit.')
      )
    ),
    h('div', { class: 'card' },
      h('div', { class: 'filters' },
        h('div', { class: 'field' }, h('label', { for: 'f-page' }, 'Page'), pageSel),
        h('div', { class: 'field' }, h('label', { for: 'f-user' }, 'Person'), userSel),
        h('div', { class: 'field' }, h('label', { for: 'f-action' }, 'Type'), actionSel)
      ),
      first.items.length ? list : h('p', { class: 'muted' }, 'Nothing here yet.'),
      h('div', { class: 'mt' }, more)
    )
  );
}

// --- my account

function viewAccount() {
  const err = h('div');
  const cur = h('input', { type: 'password', id: 'cur', autocomplete: 'current-password', required: true });
  const pw = h('input', { type: 'password', id: 'npw', autocomplete: 'new-password', required: true, minLength: 12 });
  const pw2 = h('input', { type: 'password', id: 'npw2', autocomplete: 'new-password', required: true });
  render(
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'My account'), h('p', { class: 'muted' }, `${state.me.name ? `${state.me.name} · ` : ''}${state.me.email} · ${state.me.role === 'superuser' ? 'Owner' : 'Admin'}`))),
    h('div', { class: 'card narrow' },
      h('h2', {}, 'Change password'),
      err,
      h('form', {
        onsubmit: async (e) => {
          e.preventDefault();
          err.replaceChildren();
          if (pw.value !== pw2.value) return err.replaceChildren(errorBox('The two new passwords don’t match.'));
          try {
            await api('POST', '/password', { currentPassword: cur.value, password: pw.value });
            e.target.reset();
            err.replaceChildren(h('div', { class: 'notice notice--ok' }, 'Password changed. Other devices were signed out.'));
          } catch (e) {
            err.replaceChildren(errorBox(e.message));
          }
        },
      },
        h('input', { type: 'email', value: state.me.email, autocomplete: 'username', hidden: true, readOnly: true }),
        h('div', { class: 'field' }, h('label', { for: 'cur' }, 'Current password'), cur),
        h('div', { class: 'field' }, h('label', { for: 'npw' }, 'New password'), pw, h('div', { class: 'hint' }, 'At least 12 characters.')),
        h('div', { class: 'field' }, h('label', { for: 'npw2' }, 'Type it again'), pw2),
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Change password')
      )
    )
  );
}

// ------------------------------------------------------------------ router

let lastHash = location.hash;
async function route() {
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());

  if (parts[0] === 'set-password') return viewSetPassword(params);
  if (!state.me) {
    try {
      state.me = (await api('GET', '/me')).user;
    } catch {
      showChrome();
      return viewLogin();
    }
  }
  if (parts[0] === 'login') {
    location.hash = '#/pages';
    return;
  }
  showChrome();
  if (parts[0] !== 'edit') state.editor = null;
  try {
    if (parts[0] === 'edit' && parts[1]) await viewEdit(parts[1]);
    else if (parts[0] === 'users') await viewUsers();
    else if (parts[0] === 'activity') await viewActivity(params);
    else if (parts[0] === 'account') viewAccount();
    else await viewPages();
  } catch (e) {
    if (e.status !== 401) render(errorBox(e.message));
  }
}

window.addEventListener('hashchange', (e) => {
  if (isDirty() && !confirm('You have unsaved changes on this page. Leave without saving?')) {
    history.replaceState(null, '', lastHash);
    return;
  }
  lastHash = location.hash;
  route();
});
window.addEventListener('beforeunload', (e) => {
  if (isDirty()) e.preventDefault();
});
$('[data-logout]').addEventListener('click', async () => {
  if (isDirty() && !confirm('You have unsaved changes. Sign out anyway?')) return;
  await api('POST', '/logout').catch(() => {});
  state.me = null;
  state.editor = null;
  state.pages = null;
  showChrome();
  location.hash = '#/login';
});

route();
