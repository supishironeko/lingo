/**
 * Local tutor quality helpers for LINGO:
 * - Prompt-injection-safe learner data formatting
 * - Exact token-budget history trimming (dropping earliest complete turn pairs first)
 * - Correction grounding against the learner's real text
 * - Conservative local grammar rules (past tense with clear marker, a/an with phonetic exceptions, safe agreement)
 * - Language sanity checks (Bahasa Indonesia explanations/hints vs English replies/examples)
 * - Graceful JSON recovery when an optional trailing field is truncated
 */

// Common Bahasa Indonesia function words / tutor phrasing markers
const INDONESIAN_MARKERS = new Set([
  'aku', 'saya', 'kamu', 'anda', 'dia', 'kita', 'kami', 'mereka',
  'yang', 'dan', 'atau', 'tapi', 'tetapi', 'karena', 'sebab', 'jadi',
  'untuk', 'buat', 'dari', 'ke', 'di', 'pada', 'dengan', 'tanpa',
  'tidak', 'bukan', 'belum', 'sudah', 'akan', 'sedang', 'pernah',
  'bisa', 'dapat', 'mau', 'ingin', 'harus', 'perlu', 'boleh', 'jangan',
  'ini', 'itu', 'sini', 'situ', 'sana', 'ada', 'juga', 'lagi', 'saja',
  'hanya', 'sangat', 'lebih', 'paling', 'kalau', 'jika', 'bila', 'saat',
  'ketika', 'sebelum', 'sesudah', 'setelah', 'waktu', 'lampau', 'masa',
  'lalu', 'sekarang', 'hari', 'kemarin', 'besok', 'minggu', 'kata',
  'kalimat', 'bentuk', 'subjek', 'kerja', 'tunggal', 'jamak', 'bunyi',
  'vokal', 'konsonan', 'huruf', 'akhiran', 'gunakan', 'pakai', 'coba',
  'jawab', 'bilang', 'tanya', 'sebutkan', 'ceritakan', 'lanjutkan',
  'ubah', 'berubah', 'diubah', 'menjadi', 'artinya', 'berarti', 'makna',
  'contoh', 'pola', 'misalnya', 'seperti', 'bahasa', 'inggris',
  'gimana', 'bagaimana', 'kenapa', 'mengapa', 'siapa', 'berapa', 'mana',
  'maaf', 'tolong', 'terima', 'kasih', 'silakan', 'ya', 'tidak', 'nggak',
  'gak', 'udah', 'aja', 'dong', 'nih', 'sih', 'kok', 'banget',
  'pesan', 'tiket', 'tiketnya', 'kafe', 'kopi', 'gula', 'pelan', 'sedikit',
  'berkebun', 'pergi', 'beli', 'makan', 'minum', 'kerja', 'bekerja',
  'ringan', 'lampu', 'tagihan', 'paruh', 'cahaya', 'terang',
  'penanda', 'menunjukkan', 'menyatakan', 'meminta', 'menyebut', 'menjelaskan',
  'sesuai', 'konteks', 'pengganti', 'pilihan', 'sopan', 'halus', 'alami',
  'tambahan', 'tambahkan', 'hilangkan', 'ganti', 'diganti', 'benar', 'salah',
  'tepat', 'kurang', 'cocok', 'dipakai', 'digunakan', 'diawali', 'diikuti',
]);

// Common English function words
const ENGLISH_MARKERS = new Set([
  'the', 'a', 'an', 'i', 'you', 'he', 'she', 'it', 'we', 'they',
  'me', 'him', 'her', 'us', 'them', 'my', 'your', 'his', 'our', 'their',
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', "don't", "doesn't", "didn't",
  'will', 'would', 'can', 'could', 'should', 'may', 'might', 'must',
  'in', 'on', 'at', 'to', 'for', 'with', 'without', 'from', 'of', 'by', 'about',
  'and', 'or', 'but', 'so', 'because', 'if', 'when', 'while', 'that', 'this',
  'these', 'those', 'there', 'here', 'not', 'no', 'yes', 'please', 'thanks',
  'what', 'where', 'who', 'why', 'how', 'which',
  'yesterday', 'today', 'tomorrow', 'last', 'next', 'ago', 'every', 'always',
  'never', 'often', 'sometimes', 'already', 'yet', 'just', 'very', 'really',
  'use', 'using', 'instead', 'means', 'meaning', 'sentence', 'word', 'verb',
  'tense', 'past', 'present', 'subject', 'singular', 'plural', 'vowel',
  'consonant', 'sound', 'before', 'after', 'try', 'saying', 'answer', 'ask',
  'example', 'tip', 'hint', 'note', 'pattern', 'frame', 'reply', 'say', 'tell',
  'question', 'correct', 'wrong', 'error', 'grammar', 'phrase', 'context',
  'light', 'heavy', 'lamp', 'bill', 'coffee', 'shop', 'cafe', 'bag',
]);

// Unambiguous irregular/regular verbs: base/3sg -> past
const PRESENT_TO_PAST = new Map([
  // Irregulars
  ['go', 'went'], ['goes', 'went'],
  ['eat', 'ate'], ['eats', 'ate'],
  ['drink', 'drank'], ['drinks', 'drank'],
  ['buy', 'bought'], ['buys', 'bought'],
  ['see', 'saw'], ['sees', 'saw'],
  ['come', 'came'], ['comes', 'came'],
  ['take', 'took'], ['takes', 'took'],
  ['make', 'made'], ['makes', 'made'],
  ['give', 'gave'], ['gives', 'gave'],
  ['get', 'got'], ['gets', 'got'],
  ['meet', 'met'], ['meets', 'met'],
  ['sleep', 'slept'], ['sleeps', 'slept'],
  ['wake', 'woke'], ['wakes', 'woke'],
  ['drive', 'drove'], ['drives', 'drove'],
  ['write', 'wrote'], ['writes', 'wrote'],
  ['speak', 'spoke'], ['speaks', 'spoke'],
  ['run', 'ran'], ['runs', 'ran'],
  ['swim', 'swam'], ['swims', 'swam'],
  ['sing', 'sang'], ['sings', 'sang'],
  ['bring', 'brought'], ['brings', 'brought'],
  ['think', 'thought'], ['thinks', 'thought'],
  ['find', 'found'], ['finds', 'found'],
  ['leave', 'left'], ['leaves', 'left'],
  ['feel', 'felt'], ['feels', 'felt'],
  ['tell', 'told'], ['tells', 'told'],
  ['say', 'said'], ['says', 'said'],
  ['hear', 'heard'], ['hears', 'heard'],
  ['pay', 'paid'], ['pays', 'paid'],
  ['send', 'sent'], ['sends', 'sent'],
  ['spend', 'spent'], ['spends', 'spent'],
  ['lose', 'lost'], ['loses', 'lost'],
  ['win', 'won'], ['wins', 'won'],
  ['begin', 'began'], ['begins', 'began'],
  ['break', 'broke'], ['breaks', 'broke'],
  ['choose', 'chose'], ['chooses', 'chose'],
  ['fall', 'fell'], ['falls', 'fell'],
  ['fly', 'flew'], ['flies', 'flew'],
  ['forget', 'forgot'], ['forgets', 'forgot'],
  ['grow', 'grew'], ['grows', 'grew'],
  ['know', 'knew'], ['knows', 'knew'],
  ['ride', 'rode'], ['rides', 'rode'],
  ['sell', 'sold'], ['sells', 'sold'],
  ['sit', 'sat'], ['sits', 'sat'],
  ['stand', 'stood'], ['stands', 'stood'],
  ['teach', 'taught'], ['teaches', 'taught'],
  ['wear', 'wore'], ['wears', 'wore'],
  ['am', 'was'], ['is', 'was'], ['are', 'were'],
  ["don't", "didn't"], ["doesn't", "didn't"],
  // Unambiguous common regular verbs
  ['visit', 'visited'], ['visits', 'visited'],
  ['walk', 'walked'], ['walks', 'walked'],
  ['play', 'played'], ['plays', 'played'],
  ['watch', 'watched'], ['watches', 'watched'],
  ['work', 'worked'], ['works', 'worked'],
  ['study', 'studied'], ['studies', 'studied'],
  ['cook', 'cooked'], ['cooks', 'cooked'],
  ['clean', 'cleaned'], ['cleans', 'cleaned'],
  ['talk', 'talked'], ['talks', 'talked'],
  ['call', 'called'], ['calls', 'called'],
  ['stay', 'stayed'], ['stays', 'stayed'],
  ['arrive', 'arrived'], ['arrives', 'arrived'],
  ['finish', 'finished'], ['finishes', 'finished'],
  ['start', 'started'], ['starts', 'started'],
  ['listen', 'listened'], ['listens', 'listened'],
  ['travel', 'traveled'], ['travels', 'traveled'],
  ['learn', 'learned'], ['learns', 'learned'],
  ['try', 'tried'], ['tries', 'tried'],
  ['help', 'helped'], ['helps', 'helped'],
  ['wait', 'waited'], ['waits', 'waited'],
  ['ask', 'asked'], ['asks', 'asked'],
  ['order', 'ordered'], ['orders', 'ordered'],
  ['decide', 'decided'], ['decides', 'decided'],
  ['enjoy', 'enjoyed'], ['enjoys', 'enjoyed'],
  ['miss', 'missed'], ['misses', 'missed'],
  ['open', 'opened'], ['opens', 'opened'],
  ['close', 'closed'], ['closes', 'closed'],
  ['move', 'moved'], ['moves', 'moved'],
  ['live', 'lived'], ['lives', 'lived'],
  ['rain', 'rained'], ['rains', 'rained'],
]);

// Irregular past -> base form (for "didn't + past" errors)
const PAST_TO_BASE = new Map([
  ['went', 'go'], ['ate', 'eat'], ['drank', 'drink'], ['bought', 'buy'],
  ['saw', 'see'], ['came', 'come'], ['took', 'take'], ['made', 'make'],
  ['gave', 'give'], ['got', 'get'], ['had', 'have'], ['met', 'meet'],
  ['slept', 'sleep'], ['woke', 'wake'], ['drove', 'drive'], ['wrote', 'write'],
  ['spoke', 'speak'], ['ran', 'run'], ['swam', 'swim'], ['sang', 'sing'],
  ['brought', 'bring'], ['thought', 'think'], ['found', 'find'], ['left', 'leave'],
  ['felt', 'feel'], ['told', 'tell'], ['said', 'say'], ['heard', 'hear'],
  ['paid', 'pay'], ['sent', 'send'], ['spent', 'spent'], ['lost', 'lose'],
  ['won', 'win'], ['began', 'begin'], ['broke', 'break'], ['chose', 'choose'],
  ['fell', 'fall'], ['flew', 'fly'], ['forgot', 'forget'], ['grew', 'grow'],
  ['knew', 'know'], ['rode', 'ride'], ['sold', 'sell'], ['sat', 'sit'],
  ['stood', 'stand'], ['taught', 'teach'], ['wore', 'wear'],
]);
// Fix typo above: spent -> spend
PAST_TO_BASE.set('spent', 'spend');

// Safe 3rd-person singular simple present verbs (excluding forms identical to past tense like read/put/cut/hit/set/let/cost/hurt)
const BASE_TO_3SG = new Map([
  ['play', 'plays'], ['like', 'likes'], ['love', 'loves'], ['want', 'wants'],
  ['need', 'needs'], ['work', 'works'], ['live', 'lives'], ['go', 'goes'],
  ['do', 'does'], ['have', 'has'], ['eat', 'eats'], ['drink', 'drinks'],
  ['speak', 'speaks'], ['study', 'studies'], ['watch', 'watches'], ['walk', 'walks'],
  ['run', 'runs'], ['sleep', 'sleeps'], ['write', 'writes'], ['cook', 'cooks'],
  ['clean', 'cleans'], ['drive', 'drives'], ['take', 'takes'], ['make', 'makes'],
  ['give', 'gives'], ['get', 'gets'], ['come', 'comes'], ['see', 'sees'],
  ['know', 'knows'], ['think', 'thinks'], ['feel', 'feels'], ['look', 'looks'],
  ['seem', 'seems'], ['help', 'helps'], ['talk', 'talks'], ['listen', 'listens'],
  ['sing', 'sings'], ['swim', 'swims'], ['buy', 'buys'], ['sell', 'sells'],
  ['teach', 'teaches'], ['learn', 'learns'], ['try', 'tries'], ['fly', 'flies'],
  ['cry', 'cries'], ['stay', 'stays'], ['visit', 'visits'], ['enjoy', 'enjoys'],
  ['miss', 'misses'], ['prefer', 'prefers'], ['hate', 'hates'], ['wear', 'wears'],
  ['bring', 'brings'], ['spend', 'spends'], ['wake', 'wakes'], ['ride', 'rides'],
  ["don't", "doesn't"], ['are', 'is'], ['am', 'is'], ['were', 'was'],
]);

// Silent-h words taking "an"
const SILENT_H_WORDS = new Set([
  'hour', 'hours', 'hourly', 'honest', 'honestly', 'honesty',
  'honor', 'honour', 'honorable', 'honourable', 'honorary', 'honourary',
  'heir', 'heiress', 'heirloom',
]);

// Ambiguous h-words (dialect-dependent US/UK) — skip to stay conservative
const AMBIGUOUS_H_WORDS = new Set(['herb', 'herbs', 'herbal', 'historic', 'historical', 'hotel']);

// Words starting with vowel letter but consonant sound (/juː/ or /w/) taking "a"
const CONSONANT_SOUND_VOWEL_WORDS = new Set([
  'one', 'once', 'one-way', 'one-time', 'one-day', 'one-hour',
  'use', 'used', 'user', 'users', 'useful', 'useless', 'usual', 'usually', 'usage',
  'utensil', 'utensils', 'utility', 'utilities', 'utopia', 'ukulele', 'uranium',
  'unit', 'units', 'union', 'unions', 'unique', 'unicorn', 'unicorns',
  'uniform', 'uniforms', 'unisex', 'unicycle', 'united', 'universal',
  'university', 'universities', 'unanimous', 'unilateral',
  'euro', 'euros', 'european', 'europeans', 'eulogy', 'euphemism', 'eucalyptus', 'euphoria', 'ewe',
]);

export function sanitizeDataField(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\[\/?[A-Z\s-]+\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function stripModelArtifacts(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\/?think>/gi, '')
    .replace(/^\s*(?:Lino|Assistant|Reply)\s*:\s*/i, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(text) {
  if (!text) return [];
  return (text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || []);
}

function stripQuotedSpans(text) {
  if (!text) return '';
  return text
    .replace(/"[^"]*"/g, ' ')
    .replace(/“[^”]*”/g, ' ')
    .replace(/'[^']{2,}'/g, ' ');
}

/**
 * Estimates whether a text is predominantly Indonesian (not English).
 */
export function isPredominantlyIndonesian(text) {
  const words = tokenizeWords(text);
  if (words.length === 0) return false;

  let idCount = 0;
  let enCount = 0;
  for (const w of words) {
    const isId = INDONESIAN_MARKERS.has(w);
    const isEn = ENGLISH_MARKERS.has(w);
    if (isId && !isEn) idCount++;
    else if (isEn && !isId) enCount++;
  }

  if (idCount === 0) return false;
  if (enCount === 0) return true;
  return idCount >= enCount && idCount >= 2;
}

/**
 * Checks whether an explanation/hint/meaning is written in Bahasa Indonesia
 * (ignoring quoted English example spans inside it).
 * When `requireMarker` is true (used for multi-word hints/reasons/patterns),
 * requires at least one Indonesian marker word outside quotes.
 */
export function looksLikeIndonesianExplanation(text, { requireMarker = false } = {}) {
  if (!text || typeof text !== 'string') return false;
  const unquoted = stripQuotedSpans(text);
  const words = tokenizeWords(unquoted);
  if (words.length === 0) return false;

  let idCount = 0;
  let enCount = 0;
  for (const w of words) {
    const isId = INDONESIAN_MARKERS.has(w);
    const isEn = ENGLISH_MARKERS.has(w);
    if (isId && !isEn) idCount++;
    else if (isEn && !isId) enCount++;
  }

  // If there are clear English explanation words and zero Indonesian words, reject.
  if (idCount === 0 && enCount >= 1) return false;
  // If English heavily dominates outside quotes, reject.
  if (enCount > idCount * 2 + 1 && enCount >= 3) return false;
  // For multi-word tips/reasons/patterns, require at least one Indonesian marker word.
  if (requireMarker && idCount === 0) return false;
  return true;
}

/**
 * Checks whether a sentence looks like English (used for `example` in word mode).
 */
export function looksLikeEnglishSentence(text) {
  if (!text || typeof text !== 'string') return false;
  const words = tokenizeWords(text);
  if (words.length < 2) return false;

  let idCount = 0;
  let enCount = 0;
  for (const w of words) {
    const isId = INDONESIAN_MARKERS.has(w);
    const isEn = ENGLISH_MARKERS.has(w);
    if (isId && !isEn) idCount++;
    else if (isEn && !isId) enCount++;
  }

  if (idCount >= 2 && idCount > enCount) return false;
  return true;
}

/**
 * Finds `needle` inside `haystack` normalizing whitespace and casing,
 * while returning the EXACT original substring from `haystack`!
 */
export function findGroundedSpan(haystack, needle) {
  if (typeof haystack !== 'string' || typeof needle !== 'string') return null;
  const cleanedNeedle = needle.trim().replace(/^["'“‘]+|["'”’]+$/g, '').trim();
  if (!cleanedNeedle) return null;

  // Build normalized haystack + char index map back to original haystack indices
  const normChars = [];
  const origIndices = [];
  let inSpace = false;

  for (let i = 0; i < haystack.length; i++) {
    const ch = haystack[i];
    if (/\s/.test(ch)) {
      if (normChars.length > 0 && !inSpace) {
        normChars.push(' ');
        origIndices.push(i);
        inSpace = true;
      }
    } else {
      normChars.push(ch.toLowerCase());
      origIndices.push(i);
      inSpace = false;
    }
  }
  while (normChars.length > 0 && normChars[normChars.length - 1] === ' ') {
    normChars.pop();
    origIndices.pop();
  }

  const normHaystack = normChars.join('');
  const normNeedle = cleanedNeedle.replace(/\s+/g, ' ').toLowerCase();
  if (!normNeedle) return null;

  const isWordChar = (ch) => /[a-z0-9']/i.test(ch);
  const needStartBoundary = isWordChar(normNeedle[0]);
  const needEndBoundary = isWordChar(normNeedle[normNeedle.length - 1]);

  let searchFrom = 0;
  while (searchFrom <= normHaystack.length - normNeedle.length) {
    const idx = normHaystack.indexOf(normNeedle, searchFrom);
    if (idx === -1) break;

    const endIdx = idx + normNeedle.length;
    const prevOk = !needStartBoundary || idx === 0 || !isWordChar(normHaystack[idx - 1]);
    const nextOk = !needEndBoundary || endIdx === normHaystack.length || !isWordChar(normHaystack[endIdx]);

    if (prevOk && nextOk) {
      const startOrig = origIndices[idx];
      const endOrig = origIndices[endIdx - 1] + 1;
      return {
        exact: haystack.slice(startOrig, endOrig),
        start: startOrig,
        end: endOrig,
      };
    }
    searchFrom = idx + 1;
  }

  return null;
}

function normalizeComparable(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[.,!?;:'"“”‘’()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validates and grounds a model-proposed correction against the learner's original message.
 * Returns normalized `{ wrong, right, why }` with original substring preserved, or `null` if invalid/dubious.
 */
export function validateCorrection(learnerText, candidate) {
  if (!candidate || typeof candidate !== 'object') return null;
  if (typeof learnerText !== 'string' || !learnerText.trim()) return null;

  const rawWrong = stripModelArtifacts(candidate.wrong ?? candidate.salah ?? '');
  const rawRight = stripModelArtifacts(candidate.right ?? candidate.benar ?? '');
  const rawWhy = stripModelArtifacts(candidate.why ?? candidate.alasan_id ?? '');

  if (!rawWrong || !rawRight || !rawWhy) return null;
  if (rawWhy.length < 8) return null;

  // Reject corrections on purely Indonesian messages or Indonesian spans
  if (isPredominantlyIndonesian(learnerText) && isPredominantlyIndonesian(rawWrong)) {
    return null;
  }
  if (isPredominantlyIndonesian(rawWrong)) {
    return null;
  }

  // Must ground in the learner's actual text
  const match = findGroundedSpan(learnerText, rawWrong);
  if (!match) return null;

  // Reject trivial no-op, case-only, or punctuation-only edits
  if (normalizeComparable(match.exact) === normalizeComparable(rawRight)) {
    return null;
  }

  // Reject if explanation is not Bahasa Indonesia
  if (!looksLikeIndonesianExplanation(rawWhy, { requireMarker: true })) {
    return null;
  }

  // Reject wildly disproportionate rewrites (e.g., replacing 1 word with a full paragraph)
  const wrongWords = tokenizeWords(match.exact);
  const rightWords = tokenizeWords(rawRight);
  if (wrongWords.length === 0 || rightWords.length === 0) return null;
  if (rightWords.length > Math.max(wrongWords.length + 4, wrongWords.length * 2 + 2)) {
    return null;
  }

  return {
    wrong: match.exact,
    right: rawRight,
    why: rawWhy,
  };
}

function matchCase(template, replacement) {
  if (!template || !replacement) return replacement;
  if (template[0] === template[0].toUpperCase() && template[0] !== template[0].toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function checkArticleError(sentence) {
  const re = /\b(a|an)\s+([A-Za-z][A-Za-z'-]*)\b/gi;
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const article = m[1];
    const word = m[2];
    const lowerArt = article.toLowerCase();
    const lowerWord = word.toLowerCase();

    // Conservative skips: acronyms/ALL-CAPS, capitalized proper nouns, single letters, Indonesian words, ambiguous h-words
    if (word.length < 2) continue;
    if (word === word.toUpperCase()) continue;
    if (word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase()) continue;
    if (AMBIGUOUS_H_WORDS.has(lowerWord)) continue;
    if (INDONESIAN_MARKERS.has(lowerWord) && !ENGLISH_MARKERS.has(lowerWord)) continue;

    // Skip unknown "eu-" or "uni-" words not in our verified set
    if (
      (lowerWord.startsWith('eu') || lowerWord.startsWith('uni')) &&
      !CONSONANT_SOUND_VOWEL_WORDS.has(lowerWord)
    ) {
      continue;
    }

    const startsVowelLetter = /^[aeiou]/.test(lowerWord);
    const isSilentH = SILENT_H_WORDS.has(lowerWord);
    const isConsonantSoundVowel = CONSONANT_SOUND_VOWEL_WORDS.has(lowerWord);

    const expectsAn = isSilentH || (startsVowelLetter && !isConsonantSoundVowel);

    if (expectsAn && lowerArt === 'a') {
      const exactWrong = sentence.slice(m.index, m.index + m[0].length);
      const fixedArt = matchCase(article, 'an');
      const why = isSilentH
        ? `Kata "${word}" diawali bunyi vokal karena huruf "h" tidak dibaca, jadi gunakan "an", bukan "a".`
        : `Gunakan "an" sebelum kata yang diawali bunyi vokal seperti "${word}", bukan "a".`;
      return {
        wrong: exactWrong,
        right: `${fixedArt} ${word}`,
        why,
      };
    }

    if (!expectsAn && lowerArt === 'an') {
      const exactWrong = sentence.slice(m.index, m.index + m[0].length);
      const fixedArt = matchCase(article, 'a');
      const why = isConsonantSoundVowel
        ? `Kata "${word}" diawali bunyi konsonan saat diucapkan, jadi gunakan "a", bukan "an".`
        : `Gunakan "a" sebelum kata yang diawali bunyi konsonan seperti "${word}", bukan "an".`;
      return {
        wrong: exactWrong,
        right: `${fixedArt} ${word}`,
        why,
      };
    }
  }
  return null;
}

const PAST_MARKER_RE = /\b(yesterday|last\s+(?:night|week|month|year|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|summer|winter|spring|fall|autumn|holiday)|(?:\d+|a|one|two|three|four|five|six|seven|eight|nine|ten|a\s+few|several)\s+(?:minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years)\s+ago)\b/i;

const NON_PAST_OVERRIDE_RE = /\b(today|now|right now|tomorrow|every day|everyday|usually|always|next\s+(?:week|month|year))\b/i;

function checkDidntPastError(sentence) {
  const re = /\b(didn't|did\s+not)\s+([a-z]+)\b/gi;
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const aux = m[1];
    const verb = m[2];
    const base = PAST_TO_BASE.get(verb.toLowerCase());
    if (!base) continue;
    const exactWrong = sentence.slice(m.index, m.index + m[0].length);
    return {
      wrong: exactWrong,
      right: `${aux} ${base}`,
      why: `Setelah "${aux}", kata kerja kembali ke bentuk dasar "${base}", bukan "${verb}".`,
    };
  }
  return null;
}

function checkPastTenseError(sentence) {
  const markerMatch = sentence.match(PAST_MARKER_RE);
  if (!markerMatch) return null;
  if (NON_PAST_OVERRIDE_RE.test(sentence)) return null;

  const markerText = markerMatch[0];
  // Match subject pronoun (or simple "my <noun>") + optional adverb + present verb
  const re = /\b(I|you|we|they|he|she|it|my\s+(?:sister|brother|mom|mother|dad|father|friend|friends|family|parents|boss|teacher))\s+(?:(also|just|really|almost|only)\s+)?([a-z]+(?:'[a-z]+)?)\b/gi;
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const subj = m[1];
    const adv = m[2] || '';
    const verb = m[3];
    const lowerVerb = verb.toLowerCase();

    const pastForm = PRESENT_TO_PAST.get(lowerVerb);
    if (!pastForm) continue;

    // Check what precedes the subject to avoid infinitives/questions/modals/auxiliaries/causatives/perception verbs
    const before = sentence.slice(0, m.index).trimEnd();
    if (/\b(?:to|will|won't|would|wouldn't|can|can't|could|couldn't|should|shouldn't|might|must|did|didn't|does|doesn't|do|don't|want\s+to|going\s+to|used\s+to|let|let's|make|made|help|helped|saw|see|seen|heard|hear|watched|watch|felt|feel)\s*$/i.test(before)) {
      continue;
    }

    // Avoid "have/has + past participle" ambiguity (already not in map)
    // Avoid "am/is/are" followed by nothing? No, "Yesterday I am tired" -> "was tired" is valid!
    // Avoid "I/we/they/you/he/she/it + have/has" (not in map anyway).

    const exactWrong = sentence.slice(m.index, m.index + m[0].length);
    const fixedVerb = matchCase(verb, pastForm);
    const right = adv ? `${subj} ${adv} ${fixedVerb}` : `${subj} ${fixedVerb}`;
    const why = `Karena ada penanda waktu lampau "${markerText}", gunakan bentuk lampau "${fixedVerb}", bukan "${verb}".`;
    return { wrong: exactWrong, right, why };
  }

  return null;
}

function checkAgreementError(sentence) {
  // Skip if sentence has past time marker (past tense rule takes precedence)
  if (PAST_MARKER_RE.test(sentence)) return null;

  // 1. Direct unambiguous "I/we/they/you" + wrong be/aux (exclude "and" to avoid compound subjects)
  const non3sgRe = /(?:^|[.!?,;]\s*|\b(?:but|because|so|that|when|if|then)\s+)(I|we|they|you)\s+(is|doesn't|has)\b/gi;
  let m;
  while ((m = non3sgRe.exec(sentence)) !== null) {
    const subj = m[1];
    const verb = m[2];
    const lowerSubj = subj.toLowerCase();
    const lowerVerb = verb.toLowerCase();

    let fixed = null;
    if (lowerVerb === 'is') fixed = lowerSubj === 'i' ? 'am' : 'are';
    else if (lowerVerb === "doesn't") fixed = "don't";
    else if (lowerVerb === 'has') fixed = 'have';
    if (!fixed) continue;

    const fullStart = m.index + m[0].length - (subj.length + 1 + verb.length);
    const exactWrong = sentence.slice(fullStart, m.index + m[0].length);
    const fixedVerb = matchCase(verb, fixed);
    return {
      wrong: exactWrong,
      right: `${subj} ${fixedVerb}`,
      why: `Untuk subjek "${subj}", gunakan "${fixedVerb}", bukan "${verb}".`,
    };
  }

  // Also "I are" -> "I am" (only at clause start, never after "and" as in "Rani and I are")
  const iAreRe = /(?:^|[.!?,;]\s*|\b(?:but|because|so|that|when|if|then)\s+)(I)\s+(are)\b/gi;
  const iAreMatch = iAreRe.exec(sentence);
  if (iAreMatch) {
    const subj = iAreMatch[1];
    const verb = iAreMatch[2];
    const fullStart = iAreMatch.index + iAreMatch[0].length - (subj.length + 1 + verb.length);
    const exactWrong = sentence.slice(fullStart, iAreMatch.index + iAreMatch[0].length);
    return {
      wrong: exactWrong,
      right: `${subj} am`,
      why: `Untuk subjek "I", gunakan "am", bukan "${verb}".`,
    };
  }

  // 2. 3rd-person singular pronoun ("He", "She", "It") at clause start + bare verb
  // Exclude "and" to avoid compound plural subjects like "Tom and she play tennis".
  const thirdSgRe = /(?:^|[.!?,;]\s*|\b(?:but|because|so|that|when|while|if|then)\s+)(he|she|it)\s+(?:(always|often|usually|sometimes|never|also|really)\s+)?([a-z]+(?:'[a-z]+)?)\b/gi;
  while ((m = thirdSgRe.exec(sentence)) !== null) {
    const subj = m[1];
    const adv = m[2] || '';
    const verb = m[3];
    const lowerVerb = verb.toLowerCase();

    const fixed = BASE_TO_3SG.get(lowerVerb);
    if (!fixed) continue;

    // Make sure this clause is NOT a question starting with Does/Did/Can/Will/etc.
    const prefixUpToSubj = sentence.slice(0, m.index + m[0].length - (subj.length + (adv ? adv.length + 1 : 0) + 1 + verb.length)).trimEnd();
    if (/\b(?:does|doesn't|did|didn't|will|won't|would|can|can't|could|should|may|might|must|let|make|help|watch|see|hear)\s*$/i.test(prefixUpToSubj)) {
      continue;
    }

    const spanLen = subj.length + (adv ? adv.length + 1 : 0) + 1 + verb.length;
    const spanStart = m.index + m[0].length - spanLen;
    const exactWrong = sentence.slice(spanStart, m.index + m[0].length);
    const fixedVerb = matchCase(verb, fixed);
    const right = adv ? `${subj} ${adv} ${fixedVerb}` : `${subj} ${fixedVerb}`;

    const why =
      lowerVerb === "don't"
        ? `Untuk subjek tunggal "${subj}", gunakan "doesn't", bukan "don't".`
        : lowerVerb === 'are' || lowerVerb === 'am' || lowerVerb === 'were'
          ? `Untuk subjek tunggal "${subj}", gunakan "${fixedVerb}", bukan "${verb}".`
          : lowerVerb === 'have'
            ? `Untuk subjek tunggal "${subj}", gunakan "has", bukan "have".`
            : `Untuk subjek tunggal "${subj}" pada simple present, kata kerja "${verb}" berubah menjadi "${fixedVerb}".`;

    return { wrong: exactWrong, right, why };
  }

  return null;
}

/**
 * Conservative local grammar error detector for high-certainty English learner mistakes.
 * Returns `{ wrong, right, why }` or `null`. Never invents errors on valid or Indonesian text.
 */
export function detectConservativeGrammarError(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  if (isPredominantlyIndonesian(text)) return null;

  // Split into sentence chunks so time markers don't leak across sentences
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);

  for (const sentence of sentences) {
    if (isPredominantlyIndonesian(sentence)) continue;

    const didntErr = checkDidntPastError(sentence);
    if (didntErr) return didntErr;

    const pastErr = checkPastTenseError(sentence);
    if (pastErr) return pastErr;

    const articleErr = checkArticleError(sentence);
    if (articleErr) return articleErr;

    const agreeErr = checkAgreementError(sentence);
    if (agreeErr) return agreeErr;
  }

  return null;
}

/**
 * Reconciles model correction with grounding validation and conservative grammar detector.
 */
export function resolveChatCorrection(learnerText, rawModelCorrection) {
  const validatedModel = validateCorrection(learnerText, rawModelCorrection);
  const localErr = detectConservativeGrammarError(learnerText);

  // If the model caught a valid, grounded error, prefer it — unless our high-confidence
  // conservative rule caught a textbook error on a different (or same) span that the model missed.
  if (validatedModel) {
    return validatedModel;
  }

  // Model returned null or an ungrounded/non-Indonesian correction; fall back to conservative rule if any.
  if (localErr) {
    // Re-ground against full learnerText to guarantee exact substring
    const grounded = findGroundedSpan(learnerText, localErr.wrong);
    if (grounded) {
      return {
        wrong: grounded.exact,
        right: localErr.right,
        why: localErr.why,
      };
    }
  }

  return null;
}

/**
 * Attempts strict JSON parse first; if truncated by maxTokens right inside an optional
 * trailing field, recovers already-complete JSON fields safely without fabricating content.
 */
export function parseOrRecoverStructuredOutput(rawOutput, mode, grammar = null) {
  if (typeof rawOutput !== 'string' || !rawOutput.trim()) {
    throw new Error('Keluaran model kosong.');
  }

  const trimmed = rawOutput.trim();

  if (grammar && typeof grammar.parse === 'function') {
    try {
      return grammar.parse(trimmed);
    } catch {
      // fall through
    }
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    // fall through to conservative recovery
  }

  // Extract a JSON string literal value by key using a proper escape-aware scanner
  const extractJsonString = (src, key) => {
    const keyRe = new RegExp(`"${key}"\\s*:\\s*"`);
    const m = keyRe.exec(src);
    if (!m) return null;
    let i = m.index + m[0].length;
    let escaped = false;
    let raw = '"';
    while (i < src.length) {
      const ch = src[i];
      raw += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      }
      i++;
    }
    return null; // Unterminated string -> do not fabricate
  };

  if (mode === 'chat') {
    const reply = extractJsonString(trimmed, 'reply_en') ?? extractJsonString(trimmed, 'reply');
    if (reply && reply.trim()) {
      // Try recovering complete koreksi/correction object if present
      let koreksi = null;
      const salah = extractJsonString(trimmed, 'salah') ?? extractJsonString(trimmed, 'wrong');
      const benar = extractJsonString(trimmed, 'benar') ?? extractJsonString(trimmed, 'right');
      const alasan = extractJsonString(trimmed, 'alasan_id') ?? extractJsonString(trimmed, 'why');
      if (salah && benar && alasan) {
        koreksi = { salah, benar, alasan_id: alasan };
      }
      const petunjuk = extractJsonString(trimmed, 'petunjuk_id') ?? extractJsonString(trimmed, 'hint') ?? '';
      return {
        reply_en: reply,
          followup_question_en: extractJsonString(trimmed, 'followup_question_en') ?? '',
        koreksi,
        petunjuk_id: petunjuk,
      };
    }
  }

  if (mode === 'help') {
    // A quoted suggestion can contain a literal ']' even when the tip is truncated.
    const arrMatch = /"(?:pilihan_en|options)"\s*:\s*(\[\s*"(?:[^"\\]|\\.)*"\s*,\s*"(?:[^"\\]|\\.)*"\s*\])/.exec(trimmed);
    if (arrMatch) {
      try {
        const parsedArr = JSON.parse(arrMatch[1]);
        if (Array.isArray(parsedArr) && parsedArr.length >= 2) {
          const pola = extractJsonString(trimmed, 'pola_id') ?? extractJsonString(trimmed, 'pattern') ?? '';
          return {
            pilihan_en: parsedArr,
            pola_id: pola,
          };
        }
      } catch {
        // fall through
      }
    }
  }

  if (mode === 'word') {
    const arti =
      extractJsonString(trimmed, 'terjemahan_indonesia') ??
      extractJsonString(trimmed, 'arti_id') ??
      extractJsonString(trimmed, 'meaning');
    const contoh =
      extractJsonString(trimmed, 'contoh_kalimat_inggris') ??
      extractJsonString(trimmed, 'contoh_en') ??
      extractJsonString(trimmed, 'example');
    const kata = extractJsonString(trimmed, 'kata') ?? extractJsonString(trimmed, 'word') ?? '';
    if (arti && contoh) {
      return {
        kata,
        terjemahan_indonesia: arti,
        contoh_kalimat_inggris: contoh,
      };
    }
  }

  throw new Error('Keluaran JSON model tidak lengkap atau tidak valid.');
}

/**
 * Counts tokens for a chat messages array using the model's real tokenizer (and chat wrapper when available).
 */
export function countMessagesTokens(messages, { tokenize, chatWrapper, tokenizer } = {}) {
  if (
    chatWrapper &&
    typeof chatWrapper === 'object' &&
    typeof chatWrapper.generateContextState === 'function' &&
    tokenizer
  ) {
    try {
      const chatHistory = messages.map((msg) => {
        if (msg.role === 'system') return { type: 'system', text: msg.content };
        if (msg.role === 'assistant') return { type: 'model', response: [msg.content] };
        return { type: 'user', text: msg.content };
      });
      // Append empty assistant response turn to include generation prompt prefix
      chatHistory.push({ type: 'model', response: [] });
      const { contextText } = chatWrapper.generateContextState({ chatHistory });
      return contextText.tokenize(tokenizer).length + 12;
    } catch {
      // Fall back to direct tokenize below
    }
  }

  const countText =
    typeof tokenize === 'function'
      ? (s) => tokenize(String(s || '')).length
      : (s) => Math.ceil(String(s || '').length / 3.5);

  let total = 16; // BOS + assistant start + empty think overhead
  for (const msg of messages) {
    total += countText(msg.content) + 8; // per-message role markers
  }
  return total;
}

/**
 * Splits a sanitized history array into earliest-first drop units.
 * Consecutive [user, assistant] turns are paired so we drop complete turn pairs together.
 */
function groupHistoryIntoDropUnits(history) {
  const units = [];
  let i = 0;
  while (i < history.length) {
    const cur = history[i];
    const next = history[i + 1];
    if (cur.role === 'user' && next && next.role === 'assistant') {
      units.push([cur, next]);
      i += 2;
    } else {
      units.push([cur]);
      i += 1;
    }
  }
  return units;
}

/**
 * Fits a request's history into the available token budget using the model's tokenizer.
 * Drops earliest complete turn pairs first without touching tutor instructions or the latest message.
 * Returns `{ promptBundle, trimmedHistory, inputTokens, droppedTurns, fits }`.
 */
export function fitPromptToTokenBudget({
  buildPrompt,
  request,
  contextSize,
  maxOutputTokens,
  formatSafetyMargin = 48,
  tokenize,
  chatWrapper,
  tokenizer,
}) {
  const inputBudget = Math.max(128, contextSize - maxOutputTokens - formatSafetyMargin);
  const originalHistory = Array.isArray(request.history) ? request.history : [];
  const units = groupHistoryIntoDropUnits(originalHistory);

  let startUnitIdx = 0;
  let droppedTurns = 0;

  while (startUnitIdx <= units.length) {
    const candidateHistory = units.slice(startUnitIdx).flat();
    const promptBundle = buildPrompt({ ...request, history: candidateHistory });
    const inputTokens = countMessagesTokens(promptBundle.messages, {
      tokenize,
      chatWrapper,
      tokenizer,
    });

    if (inputTokens <= inputBudget) {
      return {
        fits: true,
        promptBundle,
        trimmedHistory: candidateHistory,
        inputTokens,
        inputBudget,
        droppedTurns,
      };
    }

    if (startUnitIdx < units.length) {
      droppedTurns += units[startUnitIdx].length;
    }
    startUnitIdx += 1;
  }

  // Even with zero history, the latest message + system prompt exceeds inputBudget
  const emptyHistoryBundle = buildPrompt({ ...request, history: [] });
  const emptyTokens = countMessagesTokens(emptyHistoryBundle.messages, {
    tokenize,
    chatWrapper,
    tokenizer,
  });

  return {
    fits: false,
    promptBundle: emptyHistoryBundle,
    trimmedHistory: [],
    inputTokens: emptyTokens,
    inputBudget,
    droppedTurns: originalHistory.length,
  };
}
