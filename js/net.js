// Связь через несколько публичных MQTT-ретрансляторов сразу: пока жив хотя бы один, игра идёт.
// Содержимое сообщений зашифровано (crypto.js), ретранслятор видит только шум.
import { seal, open } from './crypto.js';

const RELAYS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
const STALE_MS = 15000;

export class Net {
  constructor(onStatus = () => {}) {
    this.subs = new Map();
    this.seen = new Set();
    this.onStatus = onStatus;
    this.links = RELAYS.map(url => ({ url }));
    this.links.forEach(l => this.#connect(l));
    // Главный экран шлёт состояние каждые 2 с. Если линия молчит, пересоздаём её.
    setInterval(() => this.#check(STALE_MS), 3000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.#check(5000); });
    addEventListener('online', () => this.#check(0));
  }
  #connect(link) {
    link.client?.end(true);
    link.rx = Date.now();
    const c = link.client = mqtt.connect(link.url, {
      clientId: 'kpe_' + Math.random().toString(36).slice(2, 12), clean: true,
      keepalive: 20, connectTimeout: 8000, reconnectPeriod: 2000, queueQoSZero: false,
    });
    c.on('connect', () => { link.rx = Date.now(); for (const t of this.subs.keys()) c.subscribe(t); this.#status(); });
    c.on('close', () => this.#status());
    c.on('error', () => {});
    c.on('message', (topic, payload) => { link.rx = Date.now(); this.#receive(topic, payload); });
  }
  #check(age) {
    for (const l of this.links) if (Date.now() - l.rx > age) this.#connect(l);
  }
  #status() { this.onStatus(this.connected); }
  get connected() { return this.links.filter(l => l.client.connected).length; }

  async #receive(topic, payload) {
    const sub = this.subs.get(topic);
    if (!sub) return;
    let msg;
    try { msg = await open(sub.key, payload); } catch { return; }
    if (this.seen.has(msg._i)) return;
    this.seen.add(msg._i);
    if (this.seen.size > 3000) this.seen = new Set([...this.seen].slice(-1000));
    sub.fn(msg);
  }
  on(topic, key, fn) {
    this.subs.set(topic, { key, fn });
    for (const l of this.links) if (l.client.connected) l.client.subscribe(topic);
  }
  off(topic) {
    this.subs.delete(topic);
    for (const l of this.links) if (l.client.connected) l.client.unsubscribe(topic);
  }
  async send(topic, key, msg) {
    const data = await seal(key, { ...msg, _i: Math.random().toString(36).slice(2) });
    for (const l of this.links) if (l.client.connected) l.client.publish(topic, data);
  }
}
