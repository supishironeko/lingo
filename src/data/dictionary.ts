import type { HelpModeResponse, ScenarioId, WordModeResponse } from '../types/lingo';

export interface LocalWordEntry {
  meaning: string;
  example: string;
}

/**
 * Curated local beginner-to-intermediate English-Indonesian dictionary for instant lookup
 * and honest offline/guided practice support.
 */
export const LOCAL_DICTIONARY: Record<string, LocalWordEntry> = {
  hi: { meaning: 'hai / halo (sapaan santai)', example: 'Hi Lino, nice to see you!' },
  hello: { meaning: 'halo (sapaan sopan/netral)', example: 'Hello, how can I help you?' },
  glad: { meaning: 'senang / lega', example: 'I am glad to practice with you today.' },
  practice: { meaning: 'berlatih / latihan', example: 'I practice English for ten minutes every day.' },
  today: { meaning: 'hari ini', example: 'Today feels busy but productive.' },
  going: { meaning: 'berjalan / berlangsung', example: 'How is your day going?' },
  far: { meaning: 'sejauh (so far = sejauh ini)', example: 'Everything is good so far.' },
  pretty: { meaning: 'cukup / lumayan (juga: cantik)', example: 'My day is pretty good.' },
  busy: { meaning: 'sibuk', example: 'Sorry, I was a bit busy this morning.' },
  tired: { meaning: 'lelah / capek', example: 'I feel a little tired after work.' },
  work: { meaning: 'bekerja / pekerjaan', example: 'I work from home on Fridays.' },
  worked: { meaning: 'bekerja (bentuk lampau)', example: 'Earlier today I worked on a report.' },
  coffee: { meaning: 'kopi', example: 'I drink a cup of coffee every morning.' },
  welcome: { meaning: 'selamat datang', example: 'Welcome to our coffee shop!' },
  get: { meaning: 'mendapatkan / memesan', example: 'What can I get for you today?' },
  order: { meaning: 'memesan / pesanan', example: 'I would like to order an iced latte.' },
  iced: { meaning: 'dingin / pakai es', example: 'Can I have an iced tea, please?' },
  hot: { meaning: 'panas / hangat', example: 'I prefer hot chocolate when it rains.' },
  size: { meaning: 'ukuran', example: 'What size would you like?' },
  regular: { meaning: 'ukuran sedang / standar', example: 'A regular cappuccino, please.' },
  large: { meaning: 'besar', example: 'Do you have this shirt in large?' },
  small: { meaning: 'kecil', example: 'Just a small portion, please.' },
  medium: { meaning: 'sedang (ukuran M)', example: 'I usually wear medium.' },
  sugar: { meaning: 'gula', example: 'Can I have less sugar, please?' },
  less: { meaning: 'lebih sedikit / kurangi', example: 'Less ice and less sugar, please.' },
  ice: { meaning: 'es batu', example: 'Could I get normal ice?' },
  recommend: { meaning: 'merekomendasikan / menyarankan', example: 'What drink do you recommend?' },
  fresh: { meaning: 'segar / baru dipanggang', example: 'We have fresh croissants today.' },
  total: { meaning: 'jumlah total', example: 'Your total is five dollars.' },
  pay: { meaning: 'membayar', example: 'Can I pay by card?' },
  card: { meaning: 'kartu (debit/kredit)', example: 'I would like to pay by card.' },
  cash: { meaning: 'uang tunai', example: 'I will pay with cash.' },
  please: { meaning: 'tolong / silakan (penanda sopan)', example: 'Water, please.' },
  thanks: { meaning: 'terima kasih (santai)', example: 'Thanks for your help!' },
  thank: { meaning: 'berterima kasih', example: 'Thank you very much.' },
  start: { meaning: 'mulai', example: 'To start, tell me about yourself.' },
  yourself: { meaning: 'dirimu sendiri', example: 'Could you tell me about yourself?' },
  experience: { meaning: 'pengalaman', example: 'I have two years of experience in design.' },
  strength: { meaning: 'kelebihan / kekuatan', example: 'My biggest strength is teamwork.' },
  biggest: { meaning: 'terbesar / paling utama', example: 'What is your biggest goal this year?' },
  calm: { meaning: 'tenang', example: 'I try to stay calm under pressure.' },
  organized: { meaning: 'teratur / rapi dalam mengatur', example: 'She is very organized with schedules.' },
  deadline: { meaning: 'tenggat waktu', example: 'We need to finish before the deadline.' },
  deadlines: { meaning: 'tenggat-tenggat waktu', example: 'I can manage tight deadlines.' },
  team: { meaning: 'tim', example: 'I enjoy working with a supportive team.' },
  interested: { meaning: 'tertarik', example: 'I am interested in this role.' },
  joining: { meaning: 'bergabung', example: 'Thanks for joining the meeting today.' },
  role: { meaning: 'peran / posisi kerja', example: 'What does a typical day look like in this role?' },
  wrap: { meaning: 'mengakhiri (wrap up = menutup sesi)', example: 'Before we wrap up, any questions?' },
  questions: { meaning: 'pertanyaan-pertanyaan', example: 'Do you have any questions for me?' },
  flying: { meaning: 'terbang / naik pesawat menuju', example: 'Where are you flying to today?' },
  flight: { meaning: 'penerbangan', example: 'My flight leaves at ten thirty.' },
  passport: { meaning: 'paspor', example: 'May I see your passport, please?' },
  check: { meaning: 'memeriksa / lapor masuk (check-in)', example: 'I have one bag to check in.' },
  bags: { meaning: 'tas / koper', example: 'Do you have any bags to check in?' },
  suitcase: { meaning: 'koper', example: 'My suitcase is quite heavy.' },
  backpack: { meaning: 'ransel', example: 'I only carry a small backpack.' },
  prefer: { meaning: 'lebih memilih / lebih suka', example: 'I prefer a window seat.' },
  window: { meaning: 'jendela', example: 'A window seat, please.' },
  aisle: { meaning: 'lorong (kursi pinggir lorong pesawat)', example: 'An aisle seat is easier to stand up.' },
  seat: { meaning: 'kursi / tempat duduk', example: 'Please have a seat.' },
  boarding: { meaning: 'naik ke pesawat', example: 'Here is your boarding pass.' },
  gate: { meaning: 'gerbang keberangkatan', example: 'Your flight boards at Gate B12.' },
  directions: { meaning: 'petunjuk arah', example: 'Do you need directions to the gate?' },
  security: { meaning: 'pemeriksaan keamanan', example: 'Where is the security check?' },
  clinic: { meaning: 'klinik', example: 'What brings you to the clinic today?' },
  brings: { meaning: 'membawa (what brings you = ada keperluan apa)', example: 'What brings you here today?' },
  sore: { meaning: 'sakit / perih (sore throat = sakit tenggorokan)', example: 'I have a sore throat.' },
  throat: { meaning: 'tenggorokan', example: 'Warm tea helps a sore throat.' },
  cough: { meaning: 'batuk', example: 'I have had a dry cough since yesterday.' },
  headache: { meaning: 'sakit kepala', example: 'I have a mild headache today.' },
  fever: { meaning: 'demam', example: 'She has a mild fever.' },
  mild: { meaning: 'ringan / tidak parah', example: 'It is just a mild cold.' },
  stomach: { meaning: 'perut', example: 'My stomach hurts after eating spicy food.' },
  hurts: { meaning: 'terasa sakit / nyeri', example: 'My knee hurts when I walk.' },
  dizzy: { meaning: 'pusing / berkunang-kunang', example: 'I feel a bit dizzy.' },
  medicine: { meaning: 'obat', example: 'Take this medicine after meals.' },
  allergies: { meaning: 'alergi', example: 'Do you have any medicine allergies?' },
  prescribe: { meaning: 'meresepkan obat', example: 'The doctor will prescribe simple medicine.' },
  rest: { meaning: 'beristirahat', example: 'Please get enough rest tonight.' },
  warm: { meaning: 'hangat', example: 'Drink plenty of warm water.' },
  meals: { meaning: 'waktu makan', example: 'Take the medicine after meals.' },
  meet: { meaning: 'bertemu', example: 'Nice to meet you!' },
  meetup: { meaning: 'acara kumpul komunitas', example: 'Is this your first time at this meetup?' },
  first: { meaning: 'pertama', example: 'This is my first time visiting Bali.' },
  hobbies: { meaning: 'hobi', example: 'What hobbies do you enjoy?' },
  enjoy: { meaning: 'menikmati / suka', example: 'I enjoy cooking simple meals.' },
  reception: { meaning: 'resepsionis / meja penerima tamu', example: 'Hello, clinic reception speaking.' },
  speaking: { meaning: 'yang berbicara (di telepon)', example: 'This is Lino speaking.' },
  help: { meaning: 'membantu / bantuan', example: 'How can I help you today?' },
  appointment: { meaning: 'janji temu', example: 'I would like to book an appointment.' },
  book: { meaning: 'memesan jadwal / buku', example: 'Can I book a slot for Friday?' },
  reschedule: { meaning: 'menjadwalkan ulang', example: 'I need to reschedule our meeting.' },
  openings: { meaning: 'jadwal yang tersedia', example: 'We have openings on Thursday afternoon.' },
  works: { meaning: 'cocok / bisa dipakai (untuk jadwal)', example: 'Friday at 10 AM works for me.' },
  repeat: { meaning: 'mengulangi', example: 'Could you repeat that slowly, please?' },
  confirm: { meaning: 'memastikan / mengonfirmasi', example: 'Could you confirm your name, please?' },
  spell: { meaning: 'mengeja huruf', example: 'Could you spell your last name?' },
  store: { meaning: 'toko', example: 'Welcome to the store!' },
  looking: { meaning: 'mencari (looking for) / melihat', example: 'I am looking for a casual shirt.' },
  specific: { meaning: 'khusus / tertentu', example: 'Are you looking for anything specific?' },
  casual: { meaning: 'santai / kasual', example: 'I need a casual jacket for travel.' },
  browsing: { meaning: 'melihat-lihat dulu', example: 'I am just browsing, thank you.' },
  wear: { meaning: 'memakai (pakaian)', example: 'What size do you usually wear?' },
  try: { meaning: 'mencoba', example: 'Can I try this jacket on?' },
  fitting: { meaning: 'ruang pas (fitting room) / pas', example: 'Where is the fitting room?' },
  fits: { meaning: 'pas ukurannya', example: 'This shirt fits really well!' },
  discount: { meaning: 'potongan harga / diskon', example: 'There is a 10% discount today.' },
  take: { meaning: 'mengambil / memutuskan beli', example: 'I will take it, please.' },
  morning: { meaning: 'pagi / selamat pagi', example: 'Morning! How is your task going?' },
  hopping: { meaning: 'bergabung cepat (hop on a call)', example: 'Thanks for hopping on this quick call.' },
  quick: { meaning: 'cepat / singkat', example: 'Let us have a quick check-in.' },
  current: { meaning: 'saat ini / sedang berjalan', example: 'How is your current project going?' },
  task: { meaning: 'tugas', example: 'I finished the main task yesterday.' },
  draft: { meaning: 'draf / rancangan awal', example: 'I just shared the first draft.' },
  details: { meaning: 'rincian / detail', example: 'I am double-checking the details.' },
  blockers: { meaning: 'kendala yang menghambat pekerjaan', example: 'Are there any blockers today?' },
  waiting: { meaning: 'menunggu', example: 'I am waiting for feedback from the team.' },
  clarify: { meaning: 'memperjelas / memastikan maksud', example: 'Could you clarify this requirement?' },
  follow: { meaning: 'menindaklanjuti (follow up)', example: 'I will follow up with them today.' },
  share: { meaning: 'membagikan / mengirim', example: 'When can you share the next update?' },
  update: { meaning: 'pembaruan / kabar terbaru', example: 'Here is a quick update on my work.' },
  version: { meaning: 'versi', example: 'I will send the updated version by 3 PM.' },
  usually: { meaning: 'biasanya', example: 'I usually wake up at six.' },
  earlier: { meaning: 'tadi / lebih awal', example: 'Earlier today I had a meeting.' },
  later: { meaning: 'nanti', example: 'I will call you later.' },
  planning: { meaning: 'merencanakan', example: 'What are you planning for the weekend?' },
  improve: { meaning: 'meningkatkan / memperbaiki', example: 'I want to improve my speaking skills.' },
  confidently: { meaning: 'dengan percaya diri', example: 'I want to speak English confidently.' },
  because: { meaning: 'karena', example: 'I was late because of heavy rain.' },
  sorry: { meaning: 'maaf', example: 'Sorry, could you say that again?' },
  could: { meaning: 'bisakah / bolehkah (lebih sopan dari can)', example: 'Could you help me with this?' },
  would: { meaning: 'ingin / mau (bentuk sopan)', example: 'I would like a glass of water.' },
  available: { meaning: 'tersedia', example: 'Is a window seat available?' },
  tomorrow: { meaning: 'besok', example: 'I will finish it tomorrow morning.' },
  yesterday: { meaning: 'kemarin', example: 'Yesterday was really busy.' },
  actually: { meaning: 'sebenarnya', example: 'Actually, I prefer tea over coffee.' },
  maybe: { meaning: 'mungkin', example: 'Maybe we can meet next week.' },
  understand: { meaning: 'mengerti / memahami', example: 'I understand most English sentences.' },
  slowly: { meaning: 'dengan pelan', example: 'Could you speak a bit more slowly?' },
  sentence: { meaning: 'kalimat', example: 'Let us build a simple sentence together.' },
};

export function normalizeWordToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[^a-zA-Z]+|[^a-zA-Z'-]+$/g, '')
    .trim();
}

export function lookupLocalWord(rawWord: string): WordModeResponse {
  const clean = normalizeWordToken(rawWord);
  const direct = LOCAL_DICTIONARY[clean];
  if (direct) {
    return {
      word: clean,
      meaning: direct.meaning,
      example: direct.example,
      isGuided: true,
      foundInLocalDict: true,
    };
  }

  // Try basic singular/stem fallback (e.g., removing trailing s/ed/ing)
  const stems = [
    clean.endsWith('s') ? clean.slice(0, -1) : '',
    clean.endsWith('es') ? clean.slice(0, -2) : '',
    clean.endsWith('ed') ? clean.slice(0, -2) : '',
    clean.endsWith('ing') ? clean.slice(0, -3) : '',
  ].filter(Boolean);

  for (const stem of stems) {
    const match = LOCAL_DICTIONARY[stem];
    if (match) {
      return {
        word: clean,
        meaning: `${match.meaning} (bentuk dari "${stem}")`,
        example: match.example,
        isGuided: true,
        foundInLocalDict: true,
      };
    }
  }

  return {
    word: clean || rawWord.trim(),
    meaning:
      'Kata ini belum ada di kamus ringkas lokal. Aktifkan mesin AI lokal untuk arti otomatis, atau ketik artimu sendiri lalu simpan.',
    example: '',
    isGuided: true,
    foundInLocalDict: false,
  };
}

interface GuidedPatternRule {
  keywords: string[];
  options: [string, string];
  pattern: string;
}

const GUIDED_HELP_RULES: GuidedPatternRule[] = [
  {
    keywords: ['pesan', 'kopi', 'minum', 'teh', 'makan', 'gula', 'es'],
    options: [
      'Can I have an iced latte with less sugar, please?',
      'I would like to order a hot coffee, please.',
    ],
    pattern: 'Can I have / I would like + [nama pesanan] + [catatan khusus], please.',
  },
  {
    keywords: ['telat', 'terlambat', 'macet', 'hujan', 'maaf'],
    options: [
      'Sorry I am late because of the heavy traffic.',
      'I apologize for the delay. It was raining heavily.',
    ],
    pattern: 'Sorry I am late + because (of) + [alasan].',
  },
  {
    keywords: ['kerja', 'kantor', 'tugas', 'laporan', 'deadline', 'progres', 'selesai'],
    options: [
      'I finished the first draft and I am checking the details now.',
      'I am almost done, and I will send the update by 3 PM.',
    ],
    pattern: 'I finished [bagian A] + and I am working on / will send [bagian B].',
  },
  {
    keywords: ['sakit', 'demam', 'batuk', 'pusing', 'dokter', 'obat', 'perut'],
    options: [
      'I have had a sore throat and a mild fever since yesterday.',
      'Should I take this medicine before or after meals?',
    ],
    pattern: 'I have (had) + a [keluhan] + since/for + [waktu].',
  },
  {
    keywords: ['bandara', 'pesawat', 'kursi', 'bagasi', 'koper', 'gate', 'tiket'],
    options: [
      'I have one suitcase to check in, and I prefer a window seat.',
      'Could you tell me how to get to my boarding gate?',
    ],
    pattern: 'I prefer + [pilihan] / Could you tell me how to get to + [tempat]?',
  },
  {
    keywords: ['janji', 'telepon', 'jadwal', 'ubah', 'pindah', 'ulang'],
    options: [
      'I am calling to reschedule my appointment to Friday morning.',
      'Sorry, could you repeat the available times, please?',
    ],
    pattern: 'I am calling to + [tujuan] / Could you repeat + [hal], please?',
  },
  {
    keywords: ['beli', 'harga', 'ukuran', 'warna', 'coba', 'toko', 'baju'],
    options: [
      'Excuse me, do you have this in medium size?',
      'How much is this? I would like to try it on.',
    ],
    pattern: 'Do you have this in + [ukuran/warna]? / I would like to try it on.',
  },
  {
    keywords: ['wawancara', 'interview', 'kenal', 'pengalaman', 'kelebihan', 'melamar'],
    options: [
      'I have two years of experience and I enjoy solving team problems.',
      'My biggest strength is staying calm and organized under deadlines.',
    ],
    pattern: 'I have [lama] of experience in [bidang] / My biggest strength is [kelebihan].',
  },
];

const SCENARIO_DEFAULT_HELP: Record<ScenarioId, { options: [string, string]; pattern: string }> = {
  bebas: {
    options: [
      'Today was a bit busy, but I want to practice English for a few minutes.',
      'I want to talk about my daily routine and learn natural phrases.',
    ],
    pattern: 'Subjek + kata kerja sederhana + keterangan waktu/alasan.',
  },
  kafe: {
    options: [
      'Can I have a regular iced latte with less sugar, please?',
      'For here, please. Can I pay by card?',
    ],
    pattern: 'Can I have + [menu] + with [less/no ...] + please?',
  },
  wawancara: {
    options: [
      'Thank you for having me. I currently work in operations and enjoy teamwork.',
      'I want to grow my skills and contribute to your team.',
    ],
    pattern: 'I currently work in [bidang] + and I enjoy / want to [tujuan].',
  },
  bandara: {
    options: [
      'Good morning! I am flying to Singapore. Here is my passport.',
      'I have one bag to check in. Could I get a window seat?',
    ],
    pattern: 'I am flying to [kota] / Could I get + [permintaan]?',
  },
  dokter: {
    options: [
      'Hi Doctor, I have a headache and a cough since yesterday.',
      'How many times a day should I take this medicine?',
    ],
    pattern: 'I have a [gejala] since [waktu] / Should I take this [kapan]?',
  },
  perkenalan: {
    options: [
      'Hi! Nice to meet you. I am from Indonesia and I love coffee.',
      'In my free time I enjoy watching movies. How about you?',
    ],
    pattern: 'I am from [asal] + and I enjoy [hobi]. How about you?',
  },
  telepon: {
    options: [
      'Hello, I would like to book an appointment for this Friday.',
      'Friday at 10 AM works for me. Thank you for confirming!',
    ],
    pattern: 'I would like to [book/reschedule] + [detail hari & jam].',
  },
  berbelanja: {
    options: [
      'Hi! I am looking for a casual jacket in medium size.',
      'This fits well! I will take it, please.',
    ],
    pattern: 'I am looking for + [barang] + in [ukuran/warna].',
  },
  kantor: {
    options: [
      'Morning! I finished the first part and now I am checking the details.',
      'I can share the updated report by 3 PM today.',
    ],
    pattern: 'I finished [A] + now I am [verb-ing B] + by [waktu].',
  },
};

export function buildGuidedHelp(
  indonesianIdea: string,
  scenarioId: ScenarioId,
): HelpModeResponse {
  const lower = indonesianIdea.toLowerCase();
  const matched = GUIDED_HELP_RULES.find((rule) =>
    rule.keywords.some((kw) => lower.includes(kw)),
  );

  const chosen = matched ?? SCENARIO_DEFAULT_HELP[scenarioId] ?? SCENARIO_DEFAULT_HELP.bebas;

  return {
    options: chosen.options,
    pattern: chosen.pattern,
    isGuided: true,
    note: 'Mode Latihan Terpandu: ini pola contoh siap edit. Aktifkan AI lokal untuk menerjemahkan idemu secara khusus.',
  };
}
