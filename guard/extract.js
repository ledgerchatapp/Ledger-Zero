// What a message contains that you may need to act on: money, phones, links, addresses of crypto wallets, days and times.
const DAYS = { en: ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'], es: ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'],
  ru: ['воскресенье','понедельник','вторник','сред[ау]','четверг','пятниц[ау]','суббот[ау]'], de: ['sonntag','montag','dienstag','mittwoch','donnerstag','freitag','samstag'],
  fr: ['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'], it: ['domenica','lunedì','martedì','mercoledì','giovedì','venerdì','sabato'],
  pt: ['domingo','segunda(?:-feira)?','terça(?:-feira)?','quarta(?:-feira)?','quinta(?:-feira)?','sexta(?:-feira)?','sábado'], ro: ['duminică','luni','marți','miercuri','joi','vineri','sâmbătă'] };
const REL = [[/(?<!\p{L})(?:today|hoy|сегодня|heute|aujourd['’]hui|oggi|hoje|azi|astăzi)(?!\p{L})/iu, 0],
  [/(?<!\p{L})(?:day after tomorrow|pasado mañana|послезавтра|übermorgen|après-demain|dopodomani|depois de amanhã|poimâine)(?!\p{L})/iu, 2],
  [/(?<!\p{L})(?:tomorrow|(?<!pasado |la |de la |por la |esta )mañana|завтра|(?<!guten )morgen|demain|domani|amanhã|mâine)(?!\p{L})/iu, 1]];
const TIME = /(?<!\d)([01]?\d|2[0-3])[:.h]([0-5]\d)(?!\d)(?:\s*(am|pm|a\.\s?m\.|p\.\s?m\.))?|(?<!\d)(1[0-2]|[1-9])\s*(am|pm)\b|(?:a las|в|um|à|alle|às|la ora)\s+([01]?\d|2[0-3])(?!\d|[:.]\d|\s*%|\s*(?:€|eur|usd|\$))/iu;
const MONEY = /(?:[€$£¥₽₹₺]|USD|EUR|USDC|USDT|ETH|BTC|RON|MXN)\s?\d[\d.,  ]*\d|(?:[€$£¥₽₹₺])\s?\d|\d[\d.,  ]*\s?(?:€|\$|£|₽|₹|₺|euros?|d[óo]lar(?:es|s)?|dollars?|pesos?|rublos?|руб\S*|lei|ron|usdc|usdt|eth|btc|eur|usd|soles|libras|pounds)(?!\p{L})/giu;
const uniq = (a) => [...new Set(a.map((x) => x.trim()))];

export function extract(text, now = new Date()) {
  const s = String(text ?? ''), out = {};
  out.links = uniq(s.match(/https?:\/\/[^\s<>"']+|www\.[^\s<>"']+/giu) ?? []).map((l) => l.replace(/[).,;!?]+$/, ''));
  const bare = s.replace(/https?:\/\/\S+|www\.\S+/giu, ' ');
  out.emails = uniq(bare.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu) ?? []);
  out.wallets = uniq(bare.match(/\b0x[0-9a-fA-F]{40,64}\b|\bbc1[a-z0-9]{25,62}\b|\b[13][1-9A-HJ-NP-Za-km-z]{25,34}\b/gu) ?? []);
  out.ibans = uniq(bare.match(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/gu) ?? []);
  out.money = uniq(bare.match(MONEY) ?? []);
  const clean = out.wallets.concat(out.ibans, out.money).reduce((t, x) => t.replace(x, ' '), bare);
  out.phones = uniq(clean.match(/(?<![\p{L}\d])\+?\d[\d\s().-]{7,16}\d(?![\p{L}\d])/gu) ?? []).filter((p) => { const d = p.replace(/\D/g, ''); return d.length >= 9 && d.length <= 15 && !/^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/.test(p); });
  let day = null; for (const [re, plus] of REL) if (re.test(s)) { day = plus; break; }
  if (day === null) for (const names of Object.values(DAYS)) { const i = names.findIndex((n) => new RegExp(`(?<!\\p{L})${n}(?!\\p{L})`, 'iu').test(s)); if (i >= 0) { day = ((i - now.getDay() + 7) % 7) || 7; break; } }
  const t = TIME.exec(clean); let hour = null, minute = 0;
  if (t) { hour = +(t[1] ?? t[4] ?? t[6]); minute = +(t[2] ?? 0); const h = (t[3] ?? t[5] ?? '').toLowerCase(); if (h.startsWith('p') && hour < 12) hour += 12; if (h.startsWith('a') && hour === 12) hour = 0;
    else if (!h && !t[2] && /de la tarde|de la noche|вечера|дня|del pomeriggio|da tarde|da noite|du soir|abends|după-amiaza|seara/iu.test(s) && hour < 12) hour += 12; }
  if (day !== null || hour !== null) { const d = new Date(now); d.setDate(d.getDate() + (day ?? 0)); d.setSeconds(0, 0); if (hour !== null) d.setHours(hour, minute); out.when = { date: d, hasTime: hour !== null, hasDay: day !== null }; }
  return out;
}
