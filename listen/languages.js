// The 25 languages of the voice model and the letters each one is written with. The model has no "language" switch:
// with other voices in the background it can jump to another language. We lock it in the decoder instead, by refusing
// every token that the chosen language cannot write.
const L = 'a-z';
export const LANGUAGES = {
  bg: ['Български', 'абвгдежзийклмнопрстуфхцчшщъьюя'], cs: ['Čeština', L + 'áčďéěíňóřšťúůýž'], da: ['Dansk', L + 'æøåé'],
  de: ['Deutsch', L + 'äöüß'], el: ['Ελληνικά', 'α-ωάέήίόύώϊϋΐΰς'], en: ['English', L], es: ['Español', L + 'áéíóúüñ'],
  et: ['Eesti', L + 'äöõüšž'], fi: ['Suomi', L + 'äöå'], fr: ['Français', L + 'àâæçéèêëîïôœùûüÿ'], hr: ['Hrvatski', L + 'čćđšž'],
  hu: ['Magyar', L + 'áéíóöőúüű'], it: ['Italiano', L + 'àèéìíîòóùú'], lt: ['Lietuvių', L + 'ąčęėįšųūž'], lv: ['Latviešu', L + 'āčēģīķļņšūž'],
  mt: ['Malti', L + 'ċġħżàèìòù'], nl: ['Nederlands', L + 'éëïóöü'], pl: ['Polski', L + 'ąćęłńóśźż'], pt: ['Português', L + 'áâãàçéêíóôõúü'],
  ro: ['Română', L + 'ăâîșțşţ'], ru: ['Русский', 'а-яё'], sk: ['Slovenčina', L + 'áäčďéíĺľňóôŕšťúýž'], sl: ['Slovenščina', L + 'čšž'],
  sv: ['Svenska', L + 'åäöé'], uk: ['Українська', 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюяʼ'],
};

/** For each token: 1 when `lang` can write it. Marks, digits and spaces are allowed everywhere. */
export function allowed(tokens, lang) {
  const spec = LANGUAGES[lang]; if (!spec) return null;
  const letters = new RegExp(`^[${spec[1]}]$`, 'iu'), out = new Uint8Array(tokens.length);
  const latin = spec[1].startsWith(L);
  tokens.forEach((t, i) => {
    if (/^<.*>$/.test(t)) return;                                    // control tokens are never text
    const ls = [...t.toLowerCase()].filter((c) => /\p{L}/u.test(c));
    out[i] = ls.every((c) => letters.test(c)) || (!latin && ls.length > 1 && /^▁?[A-Z]{2,}$/.test(t)) ? 1 : 0;
  });
  return out;
}
