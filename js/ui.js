import { deriveHost, open, unb64, normPassword } from './crypto.js';

export const LETTERS = ['А', 'Б', 'В', 'Г', 'Д', 'Е'];
export const $ = s => document.querySelector(s);

// h('div.card', {onclick}, 'текст', узел, [узлы]); строки вставляются как текст, не как HTML
export function h(spec, props, ...kids) {
  if (props != null && props !== false && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  const [tag, ...cls] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on') || k in el && k !== 'list') el[k] = v;
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  return el;
}

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
}
export const pts = n => `${n} ${plural(n, 'балл', 'балла', 'баллов')}`;
export const signed = n => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
export const num = n => n < 0 ? `−${-n}` : String(n);

// Кнопка, которая срабатывает со второго нажатия
export function sureButton(label, sure, fn) {
  let t = 0;
  const b = h('button.ghost', { type: 'button' }, label);
  const reset = () => { t = 0; b.textContent = label; b.classList.remove('danger'); };
  b.onclick = () => {
    if (t) { clearTimeout(t); reset(); fn(); return; }
    b.textContent = sure; b.classList.add('danger'); t = setTimeout(reset, 4000);
  };
  return b;
}

export function keepAwake() {
  const go = () => { if (!document.hidden) navigator.wakeLock?.request('screen').catch(() => {}); };
  go();
  document.addEventListener('visibilitychange', go);
  document.addEventListener('click', go, { once: true });
}

// Отсчёт по часам этого устройства: главный экран присылает, сколько осталось
export class Countdown {
  sync(id, left) {
    const end = Date.now() + left;
    this.end = this.id === id ? Math.min(this.end, end) : end;
    this.id = id;
  }
  get left() { return Math.max(0, (this.end || 0) - Date.now()); }
}

export const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
export const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } };

// Вход по паролю ведущего. Возвращает ключи и расшифрованные вопросы.
export async function unlock(root, heading, extra) {
  const enc = await (await fetch('data/questions.enc.json', { cache: 'no-cache' })).json();
  const attempt = async pw => {
    const keys = await deriveHost(pw, enc.salt);
    const bank = await open(keys.bankKey, unb64(enc.data));
    save('kpe.pw', normPassword(pw));
    return { ...keys, bank };
  };
  const fromLink = new URLSearchParams(location.hash.slice(1)).get('k');
  if (fromLink) history.replaceState(null, '', location.pathname);
  for (const pw of [fromLink, load('kpe.pw')]) if (pw) try { return await attempt(pw); } catch { /* спросим пароль */ }

  return new Promise(done => {
    const input = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password', autocapitalize: 'off', required: true });
    const err = h('p.error', { role: 'alert' });
    const btn = h('button.primary', { type: 'submit' }, 'Войти');
    root.replaceChildren(h('main.gate', h('img.uni', { src: 'assets/unicorn.svg', alt: '' }), h('h1', 'Квиз про Еву'),
      h('form.card', { onsubmit: async e => {
        e.preventDefault(); err.textContent = ''; btn.disabled = true; btn.textContent = 'Проверяем…';
        try { done(await attempt(input.value)); } catch { err.textContent = 'Пароль не подошёл. Проверь и введи ещё раз.'; btn.disabled = false; btn.textContent = 'Войти'; }
      } }, h('h2', heading), h('label', { htmlFor: 'pw' }, 'Пароль ведущего'), input, err, btn), extra));
    input.focus();
  });
}

// Бесплатный Netlify ставит свою плашку в правый нижний угол: отодвигаем от неё кнопки (см. .badge в style.css)
if (document.querySelector('script[data-netlify-site-id]')) document.body.classList.add('badge');
