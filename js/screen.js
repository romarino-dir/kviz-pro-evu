// Главный экран. Здесь живёт игра: он принимает ответы, считает баллы и рассылает состояние.
import * as G from './game.js';
import { deriveRoom, randomCode } from './crypto.js';
import { Net } from './net.js';
import { h, $, LETTERS, unlock, keepAwake, load, save, pts, signed, num, plural } from './ui.js';

const app = $('#app');
const host = await unlock(app, 'Открыть главный экран',
  h('p.links', h('a', { href: 'play.html' }, 'Я участник'), ' · ', h('a', { href: 'host.html' }, 'Панель ведущего')));
const { bank } = host;
keepAwake();

const inst = randomCode(8), startedAt = Date.now();
let saved = load('kpe.game');
let S = saved?.S || G.newState();
let code = saved?.code || randomCode(6);
let room, active = true, seq = 0, sendTimer = 0;

const net = new Net(n => { $('#net').hidden = n > 0; if (n) changed(); });
net.on(host.topic + '/c', host.key, onCommand);
net.on(host.topic + '/s', host.key, m => {
  // Экран открыли ещё раз: ведёт игру тот, что открыт последним
  if (active && m.inst !== inst && m.startedAt > startedAt) { active = false; standby(); }
});

async function openRoom() {
  room = await deriveRoom(code);
  net.on(room.topic + '/p', room.key, onPlayer);
}
function onPlayer(m) {
  if (!active || typeof m.pid !== 'string' || !/^[A-Z0-9]{8}$/.test(m.pid)) return;
  const now = Date.now();
  if (m.t === 'join') { if (G.join(S, m.pid, m.name, now)) changed(); }
  if (m.t === 'ans' && G.answer(S, bank, m.pid, m.id, m.a, m.x2, now)) changed();
  step();
}
const acks = [];   // последние выполненные команды, пульт ждёт здесь свой id
async function onCommand(m) {
  if (!active) return;
  if (acks.includes(m.id)) return broadcast();
  acks.push(m.id); if (acks.length > 10) acks.shift();
  if (m.c === 'next' && m.step === S.step) G.next(S, bank, Date.now());
  else if (m.c === 'board' && m.step === S.step) G.showBoard(S);
  else if (m.c === 'kick' && S.players[m.pid]) G.kick(S, m.pid);
  else if (m.c === 'restart') G.restart(S);
  else if (m.c === 'reset') {
    await net.send(room.topic + '/s', room.key, { seq: nextSeq(), phase: 'closed' });
    net.off(room.topic + '/p');
    code = randomCode(6); S = G.newState();
    await openRoom();
  }
  changed();
}
const nextSeq = () => (seq = Math.max(seq + 1, Date.now()));
function changed() {
  if (!room || !active) return;
  save('kpe.game', { S, code });
  render();
  sendTimer ||= setTimeout(broadcast, 60);
}
function broadcast() {
  clearTimeout(sendTimer); sendTimer = 0;
  if (!room || !active) return;
  const now = Date.now(), n = nextSeq();
  net.send(room.topic + '/s', room.key, { ...G.view(S, bank, now), seq: n });
  net.send(host.topic + '/s', host.key, { ...G.view(S, bank, now, true), seq: n, code, inst, startedAt, acks });
}
function step() { if (active && G.tick(S, bank, Date.now())) changed(); }

function standby() {
  app.replaceChildren(h('main.gate', h('img.uni', { src: 'assets/unicorn.svg', alt: '' }),
    h('div.card', h('h2', 'Главный экран открыт в другом окне'), h('p', 'Игра идёт там. Это окно можно закрыть.'),
      h('button.primary', { onclick: () => location.reload() }, 'Вести игру здесь'))));
}

/* ---------- Отрисовка ---------- */
let key = '', live = null;
function render() {
  const k = [S.phase, S.game, S.r, S.q, code].join('/');
  if (k !== key) {
    key = k;
    const v = VIEWS[S.phase]();
    live = v.live;
    app.replaceChildren(v.el);
  }
  live?.();
}
const playerList = () => Object.entries(S.players).map(([id, p]) => ({ id, ...p }));
// Уменьшаем текст el, пока содержимое не поместится в box
function fit(el, box) {
  el.style.fontSize = '';
  for (let k = 0.92; k > 0.35 && box.scrollHeight > box.clientHeight + 1; k *= 0.92) {
    el.style.fontSize = ''; el.style.fontSize = parseFloat(getComputedStyle(el).fontSize) * k + 'px';
  }
}
addEventListener('resize', () => live?.());
document.fonts?.ready.then(() => live?.());
const density = n => n > 24 ? 'tiny' : n > 12 ? 'small' : '';

const VIEWS = {
  lobby() {
    const url = new URL('play.html', location.href); url.hash = code;
    const qr = qrcode(0, 'M'); qr.addData(url.href); qr.make();
    const box = h('div.qr', { role: 'img', 'aria-label': 'QR-код для входа в игру' });
    box.innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });
    const names = h('div.names'), count = h('h2'), known = new Map();
    return {
      el: h('main.lobby',
        h('section.hero', h('img.uni', { src: 'assets/unicorn.svg', alt: 'Единорог' }), h('h1', 'Квиз про Еву')),
        h('section.enter', h('div.qrcard', box, h('p', 'Наведи камеру телефона'), h('p.code', 'Код игры ', h('b', code)))),
        h('section.who', count, names)),
      live() {
        const list = playerList();
        count.textContent = list.length ? `Уже в игре: ${list.length}` : 'Ждём первых гостей';
        names.className = 'names ' + density(list.length);
        for (const [id, el] of known) if (!S.players[id]) { el.remove(); known.delete(id); }
        for (const p of list) if (!known.has(p.id)) { const el = h('span.chip.pop', p.name); known.set(p.id, el); names.append(el); }
        fit(names, app.firstChild);
      },
    };
  },
  intro() {
    const r = G.round(S, bank);
    const rules = r.stake
      ? [`${pts(r.points)} за правильный ответ`, 'Уверены? Нажмите ×2 перед ответом', `С ×2 верный ответ даёт +${r.points * 2}, а ошибка отнимает ${r.points * 2}`]
      : [`${pts(r.points)} за каждый правильный ответ`];
    return { el: h('main.intro', h('img.uni', { src: 'assets/unicorn.svg', alt: '' }),
      h('div', h('p.over', `Тур ${S.r + 1} из ${bank.rounds.length}`), h('h1', r.name),
        h('ul', rules.map(x => h('li', x))),
        h('p.note', `${r.questions.length} ${plural(r.questions.length, 'вопрос', 'вопроса', 'вопросов')} по 30 секунд`))) };
  },
  question: () => questionView('open'),
  locked: () => questionView('locked'),
  reveal: () => questionView('done'),
  board() {
    return { el: h('main.board', h('h1', `Итоги после тура ${S.r + 1}`), table(G.ranking(playerList()))) };
  },
  final() {
    const list = G.ranking(playerList()), top = list.filter(p => p.place <= 3).slice(0, 3), rest = list.slice(top.length);
    const petals = h('div.petals', { 'aria-hidden': 'true' }, Array.from({ length: 36 }, (_, i) =>
      h('i', { style: `left:${(i * 37) % 100}%;animation-delay:${-(i * 0.73) % 9}s;animation-duration:${7 + i % 5}s;--c:${['#F0679E', '#C79AEB', '#FFC74A', '#fff'][i % 4]}` })));
    const tbl = rest.length ? table(rest, rest.length > 18 ? 4 : rest.length > 8 ? 3 : 2) : null;
    return { live() { if (tbl) fit(tbl, app.firstChild); }, el: h('main.final', petals, h('h1', 'Знатоки Евы'),
      h('div.podium', top.map((p, i) => h(`div.step.s${i + 1}.h${p.place}`, i === 0 && h('img.uni', { src: 'assets/unicorn.svg', alt: '' }),
        h('b.name', p.name), h('span', pts(p.score).replace('-', '−')), h('div.block', p.place)))),
      tbl) };
  },
};

function table(list, cols = list.length > 20 ? 3 : list.length > 8 ? 2 : 1) {
  return h('ol.table.c' + cols, { style: `--rows:${Math.ceil(list.length / cols)}` },
    list.map(p => h('li', h('span.place', p.place), h('span.name', p.name), h('b', num(p.score)))));
}

// До показа правильного ответа видно только, кто ответил, но не что именно
function questionView(mode) {
  const done = mode === 'done';
  const r = G.round(S, bank), q = G.question(S, bank);
  const total = playerList().length;
  const cards = q.options.map((text, i) => {
    const n = h('span.n'), chips = h('div.chips');
    const el = h(`div.opt.o${i}`, h('div.row', h('span.letter', LETTERS[i]), h('span.text', text), done && n), done && chips);
    if (done) el.classList.add(i === q.correct ? 'right' : 'wrong');
    return { el, n, chips };
  });
  const placed = new Set(), foot = h('div.foot');
  const count = h('h2'), came = h('div.chips'), side = h('aside.side', count, came);
  const corner = done ? h('div.verdict', 'Правильный ответ: ', h('b', LETTERS[q.correct]))
    : mode === 'locked' ? h('div.verdict.wait', 'Ответы приняты') : h('div.timer', { id: 'timer' });
  return {
    el: h('main.question.' + mode,
      h('header', h('div', h('p.over', `Тур ${S.r + 1}. ${r.name}`), h('p.count', `Вопрос ${S.q + 1} из ${r.questions.length} · ${pts(r.points)}${r.stake ? ' · ставка ×2' : ''}`)), corner),
      h('h1' + (q.text.length > 60 ? '.long' : ''), q.text),
      h('div.stage', h('div.opts.' + (density(total) || 'normal'), cards.map(c => c.el)), !done && side), foot),
    live() {
      const all = playerList(), wait = all.filter(p => !S.answers[p.id]);
      const names = wait.map(p => p.name).join(', ');
      for (const [pid, a] of Object.entries(S.answers)) {
        if (placed.has(pid) || !S.players[pid]) continue;
        placed.add(pid);
        if (done) cards[a.a].chips.append(h('span.chip.pop', S.players[pid].name, a.x2 && h('em', '×2'), a.delta ? h('em', signed(a.delta)) : null));
        else came.append(h('span.chip' + (mode === 'open' ? '.pop' : ''), S.players[pid].name));
      }
      if (done) {
        cards.forEach((c, i) => { fit(c.chips, c.el); c.n.textContent = Object.values(S.answers).filter(a => a.a === i).length; });
        foot.replaceChildren(h('b', `Ответили ${all.length - wait.length} из ${all.length}`), h('span', names && 'Без ответа: ' + names));
      } else {
        count.textContent = `Ответили ${all.length - wait.length} из ${all.length}`;
        fit(came, side);
        foot.replaceChildren(h('span', !names ? 'Все ответили!' : (mode === 'open' ? 'Думают: ' : 'Не успели: ') + names));
      }
    },
  };
}

setInterval(() => {
  step();
  const t = $('#timer');
  if (t && active) {
    const left = Math.max(0, S.endsAt - Date.now()), sec = String(Math.ceil(left / 1000));
    if (t.textContent !== sec) t.textContent = sec;
    t.style.setProperty('--p', left / G.QUESTION_MS);
    t.classList.toggle('hurry', left < 6000);
  }
}, 200);
setInterval(broadcast, 2000);

$('#full').hidden = !document.documentElement.requestFullscreen;
$('#full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
await openRoom();
changed();
