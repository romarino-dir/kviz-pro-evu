// Панель ведущего: пульт к главному экрану.
import { Net } from './net.js';
import { randomCode } from './crypto.js';
import { ranking } from './game.js';
import { h, $, LETTERS, unlock, keepAwake, sureButton, Countdown, num, pts, signed } from './ui.js';

const app = $('#app');
const host = await unlock(app, 'Панель ведущего');
keepAwake();

let V = null, lastAt = 0, seq = 0, inst = '', startedAt = 0, busyStep = -1;
const clock = new Countdown();
const net = new Net(() => draw());
net.on(host.topic + '/s', host.key, m => {
  if (m.inst !== inst) {
    if (m.startedAt < startedAt) return;
    inst = m.inst; startedAt = m.startedAt; seq = 0;
  }
  if (m.seq <= seq) return;
  seq = m.seq; V = m; lastAt = Date.now();
  if (m.phase === 'question') clock.sync(m.id, m.left);
  draw();
});
const RETRY_MS = 20000;   // ретранслятор иногда подключается 6-7 секунд, берём с запасом
// Повторяем команду, пока экран её не подтвердит. Повторы он узнаёт по id и второй раз не выполняет
function cmd(c, extra) {
  const id = randomCode(8), until = Date.now() + RETRY_MS;
  const push = () => {
    if (V.acks?.includes(id) || Date.now() > until) return;
    net.send(host.topic + '/c', host.key, { c, id, ...extra });
    setTimeout(push, 800);
  };
  push();
}

const status = h('p.status', { role: 'status' }), body = h('div.panel'), players = h('div.card.people');
const nextBtn = h('button.primary.next', { type: 'button', onclick: () => {
  if (!V) return;
  const step = busyStep = V.step;
  cmd('next', { step }); draw();
  setTimeout(() => { if (busyStep === step) { busyStep = -1; draw(); } }, RETRY_MS);
} });
const boardBtn = h('button.ghost', { type: 'button', onclick: () => cmd('board', { step: V.step }) }, 'Показать таблицу');
const bar = h('div.bar', boardBtn, nextBtn);
const service = h('details.card', h('summary', 'Управление игрой'),
  h('p', 'Начать заново: участники остаются, баллы обнуляются.'), sureButton('Начать заново', 'Точно обнулить баллы?', () => cmd('restart')),
  h('p', 'Новая комната: все выходят, на экране появляется новый QR-код.'), sureButton('Новая комната', 'Точно удалить всех участников?', () => cmd('reset')));
app.replaceChildren(h('main.host', h('header', h('h1', 'Квиз про Еву'), status), body, players, service), bar);

let peopleKey = '';
function draw() {
  const alive = V && Date.now() - lastAt < 9000;
  status.className = 'status ' + (alive ? 'ok' : 'bad');
  status.textContent = !net.connected ? 'Нет связи, переподключаемся…' : alive ? 'Экран на связи' : 'Главный экран не найден';
  bar.hidden = service.hidden = !V;
  if (!V) {
    const url = new URL('./', location.href).href;
    body.replaceChildren(h('div.card', h('h2', 'Открой главный экран'), h('p', 'На компьютере с проектором или телевизором открой:'), h('p', h('a', { href: url, target: '_blank' }, url)), h('p', 'Пароль тот же. Панель подключится сама.')));
    players.hidden = true;
    return;
  }
  nextBtn.hidden = V.phase === 'final';
  nextBtn.disabled = !alive || busyStep === V.step || (V.phase === 'lobby' && !V.players.length);
  nextBtn.textContent = V.phase === 'lobby' && !V.players.length ? 'Ждём участников' : V.next;
  nextBtn.classList.toggle('quiet', V.phase === 'question');
  boardBtn.hidden = V.phase !== 'reveal';
  boardBtn.disabled = !alive;
  body.replaceChildren(main());
  // Список перерисовываем только при изменениях, чтобы не сбивать нажатия
  const key = JSON.stringify([V.phase, V.players, V.answers]);
  if (key !== peopleKey) { peopleKey = key; people(); }
}

function main() {
  if (V.phase === 'lobby') return h('div.card', h('h2', 'Гости заходят'), h('p', 'Участники сканируют QR-код на главном экране. Код игры: ', h('b', V.code)));
  if (V.phase === 'final') return h('div.card', h('h2', 'Игра окончена'), h('p', 'На экране победители. Чтобы сыграть ещё раз, открой «Управление игрой».'));
  if (V.phase === 'intro') return h('div.card', h('p.over', `Тур ${V.r + 1} из ${V.rounds}`), h('h2', V.round.name), h('p', `${V.qn} вопр., ${pts(V.round.points)} за ответ${V.round.stake ? ', можно ставить ×2' : ''}`));
  if (V.phase === 'board') return h('div.card', h('p.over', `Тур ${V.r + 1}, вопрос ${V.q + 1} из ${V.qn}`), h('h2', 'На экране таблица'));
  const all = Object.values(V.answers);
  return h('div.card', h('div.top', h('p.over', `Тур ${V.r + 1} · вопрос ${V.q + 1} из ${V.qn}`), V.phase === 'question' && h('b.sec', { id: 'sec' }, Math.ceil(clock.left / 1000))),
    h('h2', V.text),
    h('ul.answers', V.options.map((o, i) => h('li' + (i === V.correct ? '.right' : ''), h(`span.letter.o${i}`, LETTERS[i]), h('span', o, i === V.correct && ' ⭐'), h('b', all.filter(a => a.a === i).length)))),
    h('p.hint', V.phase === 'question' ? 'Звёздочку и выбор участников видишь только ты' : V.phase === 'locked' ? 'Ответы приняты. Нажми кнопку, чтобы показать правильный' : 'Ответ показан на экране'));
}

function people() {
  players.hidden = !V.players.length;
  const person = (p, extra) => h('li' + (p.on ? '' : '.off'), h('span.name', p.name, !p.on && h('small', ' не в сети')), extra);
  if (V.phase === 'question' || V.phase === 'locked') {
    const wait = V.players.filter(p => !V.answers[p.id]), done = V.players.filter(p => V.answers[p.id]);
    players.replaceChildren(
      h('h3', `${V.phase === 'locked' ? 'Не успели' : 'Ещё не ответили'}: ${wait.length}`), h('ul.list.wait', wait.map(p => person(p))),
      h('h3', `Ответили: ${done.length}`), h('ul.list', done.map(p => { const a = V.answers[p.id]; return person(p, h(`span.letter.o${a.a}`, LETTERS[a.a] + (a.x2 ? ' ×2' : ''))); })));
  } else {
    players.replaceChildren(h('h3', `Участники: ${V.players.length}`), h('ul.list', ranking(V.players).map(p => {
      const a = V.phase === 'reveal' && V.answers[p.id];
      return person(p, [V.phase === 'reveal' && h('small', a ? `${LETTERS[a.a]} ${signed(a.delta)}` : 'нет ответа'), h('b', num(p.score)), sureButton('Убрать', 'Точно?', () => cmd('kick', { pid: p.id }))]);
    })));
  }
}
setInterval(() => { const s = $('#sec'); if (s) s.textContent = Math.ceil(clock.left / 1000); }, 250);
setInterval(() => { if (!V || Date.now() - lastAt > 9000) draw(); }, 3000);
draw();
