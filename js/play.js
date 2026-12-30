// Телефон участника.
import { deriveRoom, randomCode, normCode } from './crypto.js';
import { Net } from './net.js';
import { ranking, QUESTION_MS } from './game.js';
import { h, $, LETTERS, keepAwake, load, save, Countdown, pts, signed, num } from './ui.js';

const app = $('#app');
addEventListener('hashchange', () => location.reload());
const me = load('kpe.me') || {};
const code = normCode(location.hash.slice(1)) || me.code || '';
if (code !== me.code) { me.code = code; me.in = false; }
me.pid ||= randomCode(8);
save('kpe.me', me);

const uni = () => h('img.uni', { src: 'assets/unicorn.svg', alt: '' });
if (code) start(); else askCode();

function askCode(note) {
  const input = h('input.codein', { id: 'code', maxLength: 8, autocapitalize: 'characters', autocomplete: 'off', required: true });
  app.replaceChildren(h('main.phone.center', uni(), h('h1', 'Квиз про Еву'), h('form.card', { onsubmit: e => {
    e.preventDefault(); const c = normCode(input.value); if (c) { if (location.hash.slice(1) === c) location.reload(); else location.hash = c; }
  } }, h('p', note || 'Отсканируй QR-код на главном экране или введи код игры с него.'), h('label', { htmlFor: 'code' }, 'Код игры'), input, h('button.primary', 'Дальше'))));
}

async function start() {
  const room = await deriveRoom(code), clock = new Countdown();
  let V = null, seq = 0, lastAt = 0, pending = null, x2 = false, x2For = '', key = '', note = '';
  const send = m => net.send(room.topic + '/p', room.key, { pid: me.pid, ...m });
  const hello = () => { if (me.in) send({ t: 'join', name: me.name }); };
  const net = new Net(n => { if (n) hello(); draw(); });
  net.on(room.topic + '/s', room.key, m => {
    if (m.seq <= seq) return;
    seq = m.seq; V = m; lastAt = Date.now();
    if (m.phase === 'closed') {
      net.off(room.topic + '/s'); me.in = false; me.code = ''; save('kpe.me', me);
      history.replaceState(null, '', location.pathname);
      return askCode('Эта игра закончилась. Отсканируй новый QR-код на экране.');
    }
    if (m.phase === 'question') clock.sync(m.id, m.left);
    if (m.kicked.includes(me.pid)) { me.pid = randomCode(8); me.in = false; save('kpe.me', me); note = 'Ведущий убрал тебя из игры. Можно войти снова.'; }
    if (pending && (m.phase !== 'question' || m.id !== pending.id || m.answers[me.pid])) pending = null;
    if (me.in && !m.players.some(p => p.id === me.pid)) hello();
    draw();
  });
  setInterval(hello, 5000);
  setInterval(() => { if (pending) send({ t: 'ans', ...pending }); }, 1200); // повторяем, пока экран не подтвердит
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(hello, 300); });

  // Экран перерисовывается только когда меняется его содержимое
  function draw() {
    if (V?.phase === 'closed') return;
    const mine = V?.players.find(p => p.id === me.pid);
    const lost = !net.connected || (V && Date.now() - lastAt > 9000);
    $('#net').hidden = !lost || !me.in;
    // Ставка сбрасывается до сравнения, иначе новый вопрос перерисуется дважды и съест нажатие
    if (V?.phase === 'question' && x2For !== V.id) { x2For = V.id; x2 = false; }
    const k = JSON.stringify([me.in, !!V, !!mine, V?.step, mine?.name, mine?.score, V?.answers?.[me.pid], pending, x2, note]);
    if (k === key) return;
    key = k;
    if (!me.in) return joinForm();
    if (!V || !mine) return app.replaceChildren(h('main.phone.center', uni(), h('h1', 'Подключаемся…'), h('p', 'Главный экран должен быть открыт.')));
    const view = { lobby, intro, question, locked: question, reveal, board: standing, final: standing }[V.phase](mine);
    app.replaceChildren(h('div.me', h('b', mine.name), h('span', pts(mine.score).replace('-', '−'))), view);
  }

  function joinForm() {
    const input = h('input', { id: 'name', maxLength: 20, autocomplete: 'nickname', required: true, value: me.name || '' });
    app.replaceChildren(h('main.phone.center', uni(), h('h1', 'Квиз про Еву'), h('form.card', { onsubmit: e => {
      e.preventDefault(); const name = input.value.trim(); if (!name) return;
      Object.assign(me, { name, in: true }); note = ''; save('kpe.me', me); keepAwake(); hello(); draw(); scrollTo(0, 0);
    } }, note && h('p.error', note), h('label', { htmlFor: 'name' }, 'Имя или ник'), input, h('button.primary', 'Войти в игру'))));
  }
  const lobby = p => h('main.phone.center', uni(), h('h1', `${p.name}, ты в игре!`), h('p', 'Найди себя на большом экране. Скоро начнём.'));
  const intro = () => h('main.phone.center', h('p.over', `Тур ${V.r + 1} из ${V.rounds}`), h('h1', V.round.name),
    h('div.card', h('p', h('b', pts(V.round.points)), ' за правильный ответ.'),
      V.round.stake && h('p', 'Если уверен в ответе, сначала включи ', h('b', '×2'), `, потом отвечай. Угадаешь: +${V.round.points * 2}. Ошибёшься: −${V.round.points * 2}.`)));

  function question() {
    const got = V.answers[me.pid], pick = got || (pending?.id === V.id ? pending : null);
    const closed = V.phase === 'locked', on = pick ? pick.x2 : !closed && x2;
    return h('main.phone.ask', !closed && h('div.line', h('i', { id: 'line' })), h('p.over', `Вопрос ${V.q + 1} из ${V.qn}`), h('h1', V.text),
      V.round.stake && h('button.stake' + (on ? '.on' : ''), { type: 'button', disabled: closed || !!pick, 'aria-pressed': String(on), onclick: () => { x2 = !x2; draw(); } },
        h('b', '×2'), h('span', on ? `Ставка сделана: +${V.round.points * 2} или −${V.round.points * 2}` : 'Удвоить ставку')),
      h('div.btns', V.options.map((o, i) => h(`button.ans.o${i}` + (pick ? (pick.a === i ? '.picked' : '.dim') : closed ? '.dim' : ''), { type: 'button', disabled: closed || !!pick, onclick: () => {
        if (pending || clock.left <= 0) return;
        pending = { id: V.id, a: i, x2: V.round.stake && x2 };
        send({ t: 'ans', ...pending }); navigator.vibrate?.(30); draw();
      } }, h('span.letter', LETTERS[i]), h('span', o)))),
      h('p.hint', { role: 'status' }, closed ? (got ? 'Ответ принят. Сейчас узнаем правильный.' : 'Время вышло. Сейчас узнаем правильный.') : got ? 'Ответ принят. Ждём остальных.' : pending ? 'Отправляем ответ…' : ''));
  }
  function reveal() {
    const a = V.answers[me.pid], ok = a?.a === V.correct;
    return h('main.phone.center.' + (ok ? 'yes' : 'no'), ok && uni(), h('h1', !a ? 'Время вышло' : ok ? 'Верно!' : 'Мимо'),
      h('p.delta', signed(a?.delta || 0)),
      h('div.card', h('p', V.text), h('p', 'Правильный ответ: ', h('b', `${LETTERS[V.correct]}. ${V.options[V.correct]}`))));
  }
  function standing(p) {
    const list = ranking(V.players), row = list.find(x => x.id === p.id), end = V.phase === 'final';
    return h('main.phone.center', end && uni(), h('h1', end && row.place === 1 ? 'Победа!' : `Ты на ${row.place}-м месте`), h('p', `${pts(p.score).replace('-', '−')}, всего участников: ${list.length}`),
      h('ol.table', list.slice(0, 5).map(x => h('li' + (x.id === p.id ? '.mine' : ''), h('span.place', x.place), h('span.name', x.name), h('b', num(x.score))))));
  }
  setInterval(() => {
    const l = $('#line');
    if (l) {
      l.style.transform = `scaleX(${clock.left / QUESTION_MS})`; l.classList.toggle('hurry', clock.left < 6000);
    }
    draw();
  }, 250);
  draw();
}
