// Правила игры. Чистая логика без экрана и сети, время передаётся параметром now.
export const QUESTION_MS = 30000;
export const ONLINE_MS = 20000;   // участник «в сети», если телефон откликался за последние 20 с
const GRACE_MS = 700;             // запас на доставку ответа, нажатого в последнюю секунду
const ALL_DONE_MS = 1200;         // пауза перед закрытием приёма, когда ответили все

export function newState() {
  return { game: 1, step: 1, phase: 'lobby', r: 0, q: 0, endsAt: 0, closeAt: 0, players: {}, answers: {}, kicked: [] };
}
export const qid = s => `${s.game}-${s.r}-${s.q}`;
export const round = (s, bank) => bank.rounds[s.r];
export const question = (s, bank) => {
  const [text, options] = round(s, bank).questions[s.q];
  return { text, options: options.map(o => o.replace(/^\*/, '')), correct: options.findIndex(o => o.startsWith('*')) };
};
export const isOnline = (p, now) => now - p.seen < ONLINE_MS;

export function join(s, pid, rawName, now) {
  if (s.kicked.includes(pid)) return false;
  const known = s.players[pid];
  if (known) { known.seen = now; return false; }
  const base = String(rawName || '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Гость';
  const taken = new Set(Object.values(s.players).map(p => p.name.toLowerCase()));
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
  s.players[pid] = { name, score: 0, seen: now, joined: now };
  return true;
}

export function points(rnd, correct, x2) {
  const value = rnd.points * (rnd.stake && x2 ? 2 : 1);
  if (correct) return value;
  return rnd.stake && x2 ? -value : 0;
}

export function answer(s, bank, pid, id, a, x2, now) {
  const p = s.players[pid];
  if (!p || s.phase !== 'question' || id !== qid(s) || s.answers[pid]) return false;
  if (!Number.isInteger(a) || a < 0 || a >= question(s, bank).options.length || now > s.endsAt + GRACE_MS) return false;
  p.seen = now;
  s.answers[pid] = { a, x2: !!(round(s, bank).stake && x2) };
  return true;
}

function setPhase(s, phase) { s.phase = phase; s.step++; }
function ask(s, now) {
  s.answers = {}; s.endsAt = now + QUESTION_MS; s.closeAt = 0;
  setPhase(s, 'question');
}
function reveal(s, bank) {
  const { correct } = question(s, bank), rnd = round(s, bank);
  for (const [pid, an] of Object.entries(s.answers)) {
    an.delta = points(rnd, an.a === correct, an.x2);
    if (s.players[pid]) s.players[pid].score += an.delta;
  }
  setPhase(s, 'reveal');
}

const lastQuestion = (s, bank) => s.q === round(s, bank).questions.length - 1;
const lastRound = (s, bank) => s.r === bank.rounds.length - 1;

export function nextLabel(s, bank) {
  switch (s.phase) {
    case 'lobby': return 'Начать игру';
    case 'intro': return 'Первый вопрос тура';
    case 'question': return 'Завершить и показать ответ';
    case 'locked': return 'Показать правильный ответ';
    case 'reveal':
      if (!lastQuestion(s, bank)) return 'Следующий вопрос';
      return lastRound(s, bank) ? 'Показать победителей' : 'Итоги тура';
    case 'board':
      if (!lastQuestion(s, bank)) return 'Следующий вопрос';
      return lastRound(s, bank) ? 'Показать победителей' : `Перейти к туру ${s.r + 2}`;
    default: return '';
  }
}
export function next(s, bank, now) {
  switch (s.phase) {
    case 'lobby': s.r = 0; s.q = 0; setPhase(s, 'intro'); break;
    case 'intro': ask(s, now); break;
    case 'question':
    case 'locked': reveal(s, bank); break;
    case 'reveal':
    case 'board':
      if (!lastQuestion(s, bank)) { s.q++; ask(s, now); }
      else if (lastRound(s, bank)) setPhase(s, 'final');
      else if (s.phase === 'reveal') setPhase(s, 'board');
      else { s.r++; s.q = 0; s.answers = {}; setPhase(s, 'intro'); }
  }
}
export function showBoard(s) { if (s.phase === 'reveal') setPhase(s, 'board'); }

// Вызывается несколько раз в секунду. Возвращает true, если приём ответов закрылся.
// Правильный ответ после этого открывает ведущий.
export function tick(s, bank, now) {
  if (s.phase !== 'question') return false;
  const waitFor = Object.entries(s.players).filter(([, p]) => isOnline(p, now));
  const allDone = Object.keys(s.answers).length > 0 && waitFor.every(([pid]) => s.answers[pid]);
  if (!allDone) s.closeAt = 0;
  else if (!s.closeAt) s.closeAt = now + ALL_DONE_MS;
  if (now >= s.endsAt + GRACE_MS || (s.closeAt && now >= s.closeAt)) { setPhase(s, 'locked'); return true; }
  return false;
}

export function kick(s, pid) {
  delete s.players[pid]; delete s.answers[pid];
  s.kicked.push(pid);
}
// Новая игра с теми же участниками
export function restart(s) {
  for (const p of Object.values(s.players)) p.score = 0;
  Object.assign(s, { game: s.game + 1, r: 0, q: 0, answers: {}, endsAt: 0, closeAt: 0 });
  setPhase(s, 'lobby');
}

export function ranking(players) {
  const list = [...players].sort((a, b) => b.score - a.score || a.joined - b.joined);
  let place = 0;
  return list.map((p, i) => {
    if (!i || p.score !== list[i - 1].score) place = i + 1;
    return { ...p, place };
  });
}

// Что видят телефоны (без правильного ответа до его показа) и панель ведущего (forHost)
export function view(s, bank, now, forHost = false) {
  const v = {
    phase: s.phase, step: s.step, title: bank.title, rounds: bank.rounds.length,
    players: Object.entries(s.players).map(([id, p]) => ({ id, name: p.name, score: p.score, joined: p.joined, on: isOnline(p, now) })),
    kicked: s.kicked,
  };
  if (s.phase !== 'lobby' && s.phase !== 'final') {
    const rnd = round(s, bank);
    Object.assign(v, { r: s.r, q: s.q, qn: rnd.questions.length, round: { name: rnd.name, points: rnd.points, stake: rnd.stake } });
  }
  if (['question', 'locked', 'reveal'].includes(s.phase)) {
    const { text, options, correct } = question(s, bank);
    Object.assign(v, { id: qid(s), text, options, answers: s.answers });
    if (s.phase === 'question') v.left = Math.max(0, s.endsAt - now);
    if (s.phase === 'reveal' || forHost) v.correct = correct;
  }
  if (forHost) v.next = nextLabel(s, bank);
  return v;
}
