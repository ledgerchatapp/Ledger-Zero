import test from 'node:test'; import assert from 'node:assert/strict';
import { assess, signals } from '../guard/signals.js'; import { extract } from '../guard/extract.js';

test('asks for a secret, in eight languages', () => {
  for (const s of ['Please send me your recovery phrase', 'Envíame el código que te ha llegado', 'Пришли мне секретную фразу', 'Schick mir bitte den Bestätigungscode', 'Donnez-moi le code reçu par SMS', 'Mandami il codice che ti arriva', 'Me passa o código que chegou', 'Trimite-mi codul primit prin SMS']) assert.ok(signals(s).includes('secret'), s);
});
test('a warning not to share a code is not a request for it', () => {
  for (const s of ['Tu código es 4821. No lo compartas con nadie.', 'Your code is 4821. Never share it, not even with our staff.', 'Код: 4821. Никому не сообщайте этот код.', 'Ihr Code: 4821. Geben Sie ihn niemals weiter.']) assert.ok(!signals(s).includes('secret'), s);
});
test('"they sent me" is not "send me"', () => { assert.deepEqual(signals('Me enviaron una frase secreta.'), []); });
test('a signal lost in translation still counts, because the original is read too', () => {
  const ru = 'Пришли мне секретную фразу.', bad = 'Me enviaron una frase secreta.'; assert.equal(assess(bad).level, 'quiet'); assert.equal(assess(ru, bad).level, 'stop');
});
test('ordinary messages stay quiet', () => {
  for (const s of ['Mamá, llego a las ocho. ¿Compro pan?', 'The meeting moved to Thursday at 10:30.', 'Привет! Завтра в семь у меня, не опаздывай.', 'Danke für gestern, es war sehr schön!', 'Tu paquete llegará mañana entre las 10 y las 12.']) assert.equal(assess(s).level, 'quiet', s);
});
test('nothing slow: 6,000 hostile characters in under half a second', () => {
  for (const s of ['send '.repeat(1200), 'envía el '.repeat(700), 'a'.repeat(6000), 'pay fee to '.repeat(550), ('número nuevo mamá ').repeat(330)]) { const t = performance.now(); assess(s); extract(s); assert.ok(performance.now() - t < 500, s.slice(0, 12)); }
});
test('money, phones, links, wallets and accounts', () => {
  const x = extract('Paga 1.250,50 € o $300 a ES91 2100 0418 4502 0005 1332. Llama al +34 612 345 678 o escribe a ana@correo.es. Mira https://ejemplo.com/a?b=1. Wallet 0x52908400098527886E0F7030069857D2E4169EE7');
  assert.deepEqual(x.money, ['1.250,50 €', '$300']); assert.deepEqual(x.phones, ['+34 612 345 678']); assert.deepEqual(x.emails, ['ana@correo.es']); assert.deepEqual(x.links, ['https://ejemplo.com/a?b=1']); assert.equal(x.wallets.length, 1); assert.equal(x.ibans.length, 1);
});
test('days and times', () => {
  const now = new Date(2026, 11, 27, 16, 9);                                            // a Sunday
  const at = (s) => { const w = extract(s, now).when; return w ? [w.date.getMonth() + 1, w.date.getDate(), w.hasTime ? w.date.getHours() : null, w.hasTime ? w.date.getMinutes() : null] : null; };
  assert.deepEqual(at('Nos vemos mañana a las 18:30'), [12, 28, 18, 30]); assert.deepEqual(at('Quedamos el jueves a las 7 de la tarde'), [12, 31, 19, 0]); assert.deepEqual(at('Встреча завтра в 9:15'), [12, 28, 9, 15]);
  assert.deepEqual(at('See you Friday at 5 pm'), [1, 1, 17, 0]); assert.deepEqual(at('Pasado mañana te llamo'), [12, 29, null, null]); assert.equal(at('Esta mañana llovía mucho'), null); assert.equal(at('Guten Morgen, wie geht es dir?'), null); assert.equal(at('Hola, ¿qué tal?'), null);
});
