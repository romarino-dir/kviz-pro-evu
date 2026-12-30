// node tools/questions.mjs encrypt : questions.json -> data/questions.enc.json
// node tools/questions.mjs decrypt : data/questions.enc.json -> questions.json
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { deriveHost, seal, open, b64, unb64, randomCode } from '../js/crypto.js';

const at = p => new URL('../' + p, import.meta.url);
const ENC = at('data/questions.enc.json'), PLAIN = at('questions.json'), PASS = at('.host-password');
const cmd = process.argv[2];

if (cmd === 'encrypt') {
  if (!existsSync(PASS)) writeFileSync(PASS, randomCode(12).toLowerCase().replace(/(.{4})(?=.)/g, '$1-') + '\n', { mode: 0o600 });
  const bank = JSON.parse(readFileSync(PLAIN, 'utf8'));
  bank.rounds.forEach((r, i) => r.questions.forEach(([t, o], j) => {
    if (o.filter(x => x.startsWith('*')).length !== 1) throw new Error(`Тур ${i + 1}, вопрос ${j + 1} («${t}»): нужен ровно один ответ со звёздочкой`);
  }));
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  const { bankKey } = await deriveHost(readFileSync(PASS, 'utf8'), salt);
  writeFileSync(ENC, JSON.stringify({ salt, data: b64(await seal(bankKey, bank)) }) + '\n');
  console.log('Зашифровано вопросов по турам:', bank.rounds.map(r => r.questions.length).join(', '));
} else if (cmd === 'decrypt') {
  if (existsSync(PLAIN)) throw new Error('questions.json уже есть, не перезаписываю');
  const { salt, data } = JSON.parse(readFileSync(ENC, 'utf8'));
  const { bankKey } = await deriveHost(readFileSync(PASS, 'utf8'), salt);
  writeFileSync(PLAIN, JSON.stringify(await open(bankKey, unb64(data)), null, 2));
  console.log('Готово: questions.json');
} else console.log('Использование: node tools/questions.mjs encrypt | decrypt');
