import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/game.js';

const q = c => ['?', ['а', 'б', 'в', 'г'].map((x, i) => (i === c ? '*' : '') + x)];
const bank = { title: 'T', rounds: [
  { name: '1', points: 1, stake: false, questions: [q(0), q(1)] },
  { name: '2', points: 2, stake: false, questions: [q(2)] },
  { name: '3', points: 2, stake: true, questions: [q(3)] },
] };
const setup = (...names) => { const s = G.newState(); names.forEach(n => G.join(s, n, n, 0)); return s; };

test('очки по турам и ставка x2', () => {
  const [a, b, c] = bank.rounds;
  assert.deepEqual([G.points(a, true, true), G.points(a, false, true)], [1, 0]);
  assert.deepEqual([G.points(b, true, true), G.points(b, false, true)], [2, 0]);
  assert.deepEqual([G.points(c, true, false), G.points(c, false, false), G.points(c, true, true), G.points(c, false, true)], [2, 0, 4, -4]);
});
test('вопрос закрывается, когда ответили все', () => {
  const s = setup('A', 'B'); G.next(s, bank, 0); G.next(s, bank, 0);
  assert.ok(G.answer(s, bank, 'A', G.qid(s), 0, false, 100));
  assert.ok(!G.answer(s, bank, 'A', G.qid(s), 1, false, 100), 'второй ответ не принимается');
  assert.equal(G.tick(s, bank, 5000), false);
  G.answer(s, bank, 'B', G.qid(s), 1, false, 5000);
  assert.equal(G.tick(s, bank, 5000), false); assert.equal(G.tick(s, bank, 6300), true);
  assert.equal(s.phase, 'locked'); assert.equal(s.players.A.score, 0, 'до показа баллы не меняются');
  assert.ok(!('correct' in G.view(s, bank, 6300)));
  G.next(s, bank, 6300); assert.equal(s.phase, 'reveal'); assert.equal(s.players.A.score, 1); assert.equal(s.players.B.score, 0);
});
test('вопрос закрывается через 30 секунд', () => {
  const s = setup('A'); G.next(s, bank, 0); G.next(s, bank, 0);
  assert.equal(G.tick(s, bank, 30000), false); assert.equal(G.tick(s, bank, 30800), true);
  assert.ok(!G.answer(s, bank, 'A', G.qid(s), 0, false, 30900), 'после закрытия ответы не принимаются');
});
test('ушедший участник не задерживает остальных', () => {
  const s = setup('A', 'B'); G.next(s, bank, 25000); G.next(s, bank, 25000);
  G.answer(s, bank, 'A', G.qid(s), 0, false, 26000);
  G.tick(s, bank, 26000); assert.equal(G.tick(s, bank, 27300), true);
});
test('правильный ответ не попадает на телефоны до показа', () => {
  const s = setup('A'); G.next(s, bank, 0); G.next(s, bank, 0);
  assert.ok(!('correct' in G.view(s, bank, 0))); assert.equal(G.view(s, bank, 0, true).correct, 0);
  G.next(s, bank, 0); assert.equal(G.view(s, bank, 0).correct, 0);
});
test('полный ход игры', () => {
  const s = setup('A'), seq = [];
  while (s.phase !== 'final') { G.next(s, bank, 0); seq.push(s.phase); }
  assert.equal(seq.join(' '), 'intro question reveal question reveal board intro question reveal board intro question reveal final');
  G.restart(s); assert.equal(s.phase, 'lobby'); assert.equal(s.players.A.score, 0);
});
test('одинаковые имена и равные места', () => {
  const s = G.newState(); G.join(s, '1', 'Аня', 1); G.join(s, '2', ' аня ', 2); G.join(s, '3', '', 3);
  assert.deepEqual(Object.values(s.players).map(p => p.name), ['Аня', 'аня 2', 'Гость']);
  assert.deepEqual(G.ranking([{ score: 5, joined: 1 }, { score: 7, joined: 2 }, { score: 5, joined: 3 }]).map(p => p.place), [1, 2, 2]);
});
