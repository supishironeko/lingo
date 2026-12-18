import type { ScenarioDefinition, ScenarioId } from '../types/lingo';

export const SCENARIOS: ScenarioDefinition[] = [
  {
    id: 'bebas',
    title: 'Obrolan Bebas',
    shortTitle: 'Obrolan Bebas',
    subtitle: 'Ngobrol santai soal harimu, hobi, atau topik apa saja bareng Lino.',
    difficulty: 'A2',
    goal: 'Berani menyusun kalimat sederhana tentang aktivitas harian dan perasaanmu.',
    apiScenario: '',
    openingReply:
      'Hi! I am Lino. Glad to practice with you! How is your day going so far?',
    openingHint:
      'Jawab singkat saja—campur bahasa Indonesia dulu boleh.',
    starters: [
      'Hi Lino! My day is pretty good, just a bit busy.',
      'I am a little tired today, but I want to practice English.',
      'Today I worked from home and drank coffee.',
    ],
    accent: 'teal',
    iconName: 'MessageCircle',
    guidedSteps: [
      {
        prompt: 'Hi! I am Lino. How is your day going today?',
        indonesianCue: 'Ceritakan perasaan atau kondisimu hari ini.',
        templates: [
          'My day is good, thank you. How about you?',
          'I feel a bit tired today because I had a lot of work.',
          'Pretty good! I am relaxing at home right now.',
        ],
        keyWords: ['good', 'busy', 'tired', 'fine', 'great', 'okay', 'relaxing', 'today'],
        tip: 'Pola mudah: "My day is [good/busy/great]" atau "I feel [happy/tired] today."',
      },
      {
        prompt: 'Nice! What did you do earlier today, or what are you planning to do later?',
        indonesianCue: 'Ceritakan satu kegiatan tadi atau rencana nanti.',
        templates: [
          'Earlier today I worked on my laptop and had lunch.',
          'Later I want to watch a movie and rest.',
          'I went out for coffee this morning.',
        ],
        keyWords: ['work', 'worked', 'eat', 'ate', 'lunch', 'watch', 'study', 'coffee', 'plan', 'want'],
        tip: 'Untuk kegiatan yang sudah lewat, pakai verb-2 sederhana (worked, went, ate). Untuk rencana, pakai "I want to...".',
      },
      {
        prompt: 'That sounds nice! What do you usually like to do in your free time?',
        indonesianCue: 'Sebutkan hobi atau aktivitas waktu luangmu.',
        templates: [
          'In my free time, I like listening to music and reading.',
          'I usually play games or watch YouTube videos.',
          'I enjoy cooking simple food at home.',
        ],
        keyWords: ['like', 'love', 'enjoy', 'music', 'read', 'game', 'cook', 'watch', 'free time'],
        tip: 'Setelah "I like" atau "I enjoy", gunakan kata kerja berakhiran -ing (reading, cooking, watching).',
      },
      {
        prompt: 'Awesome! Why do you want to improve your English right now?',
        indonesianCue: 'Ceritakan tujuan belajarmu dalam satu kalimat.',
        templates: [
          'I want to speak more confidently at work.',
          'I want to travel abroad and talk with new people.',
          'I want to understand movies and articles without subtitles.',
        ],
        keyWords: ['work', 'travel', 'speak', 'job', 'study', 'confident', 'people', 'english'],
        tip: 'Gunakan pola tujuan: "I want to [kata kerja] so I can [hasilnya]."',
      },
    ],
  },
  {
    id: 'kafe',
    title: 'Memesan di Kafe',
    shortTitle: 'Kafe',
    subtitle: 'Pesan kopi, pilih ukuran, minta sedikit gula, dan bayar dengan sopan.',
    difficulty: 'A1',
    goal: 'Memesan minuman dan makanan dengan permintaan khusus serta menanyakan total harga.',
    apiScenario:
      'Roleplay at a cozy coffee shop. You are a friendly barista and the user is a customer. Goal: help the customer order a drink and a snack, ask about size/ice/sugar, and complete payment.',
    openingReply:
      'Welcome to Lino Coffee! What can I get for you today?',
    openingHint:
      'Mulai dengan "Can I have..." atau "I would like..." diikuti nama minuman yang kamu mau.',
    starters: [
      'Hi! Can I have an iced latte, please?',
      'I would like a hot cappuccino and a croissant.',
      'What drink do you recommend here?',
    ],
    accent: 'amber',
    iconName: 'Coffee',
    guidedSteps: [
      {
        prompt: 'Welcome to Lino Coffee! What can I get for you today?',
        indonesianCue: 'Pesan satu minuman dengan sopan.',
        templates: [
          'Hi! Can I have an iced latte, please?',
          'I would like a hot Americano, please.',
          'Could I get a matcha latte?',
        ],
        keyWords: ['coffee', 'latte', 'tea', 'matcha', 'americano', 'cappuccino', 'would like', 'can i have'],
        tip: 'Gunakan "Can I have..." atau "I would like..." agar terdengar sopan dan natural.',
      },
      {
        prompt: 'Sure! What size would you like—regular or large? And how about ice and sugar?',
        indonesianCue: 'Pilih ukuran dan atur gula atau es sesuai seleramu.',
        templates: [
          'Regular size, please. With less sugar and normal ice.',
          'Large size, please. No sugar, thank you.',
          'Regular, and could I have less ice?',
        ],
        keyWords: ['regular', 'large', 'small', 'sugar', 'less', 'no', 'ice', 'please'],
        tip: 'Untuk mengurangi sesuatu pakai "less sugar" / "less ice". Tanpa sama sekali pakai "no sugar".',
      },
      {
        prompt: 'Got it! Would you like anything to eat with that? We have fresh croissants and banana bread.',
        indonesianCue: 'Tambah camilan atau tolak dengan sopan.',
        templates: [
          'Yes, one croissant, please.',
          'No, thank you. Just the drink.',
          'How much is the banana bread?',
        ],
        keyWords: ['yes', 'no', 'croissant', 'bread', 'just', 'drink', 'how much', 'thank'],
        tip: 'Menolak sopan di kafe cukup bilang: "No, thank you. Just the drink."',
      },
      {
        prompt: 'Alright, your total is 5 dollars. For here or to go? And how would you like to pay?',
        indonesianCue: 'Pilih makan di tempat atau bawa pulang, lalu metode bayar.',
        templates: [
          'To go, please. Can I pay by card?',
          'For here, please. I will pay with cash.',
          'To go, please. Do you accept QR or card?',
        ],
        keyWords: ['here', 'to go', 'card', 'cash', 'pay', 'takeaway'],
        tip: '"For here" = minum di tempat, "To go" / "Takeaway" = dibawa pulang.',
      },
    ],
  },
  {
    id: 'wawancara',
    title: 'Wawancara Kerja',
    shortTitle: 'Wawancara',
    subtitle: 'Latihan perkenalan diri, cerita pengalaman, dan menjawab kelebihanmu.',
    difficulty: 'B1',
    goal: 'Memperkenalkan latar belakang, satu pencapaian kerja/kuliah, dan alasan melamar.',
    apiScenario:
      'Roleplay a friendly job interview. You are an HR interviewer for an international company and the user is a candidate. Goal: ask the candidate to introduce themselves, share strengths/experience, and ask one closing question.',
    openingReply:
      'Thanks for coming in today! To start, could you tell me a little about yourself?',
    openingHint:
      'Sebutkan nama, bidang kerja atau kuliahmu saat ini, dan satu hal yang sedang kamu tekuni.',
    starters: [
      'Thank you for having me. I work in customer support and enjoy solving problems.',
      'Hi! I am a fresh graduate in design and I love creating clean user interfaces.',
      'I have two years of experience in admin and project coordination.',
    ],
    accent: 'violet',
    iconName: 'Briefcase',
    guidedSteps: [
      {
        prompt: 'Thanks for joining today! Could you tell me a little about yourself?',
        indonesianCue: 'Perkenalkan peran atau latar belakangmu singkat dalam 1–2 kalimat.',
        templates: [
          'Thank you for having me. I have two years of experience in marketing.',
          'Hi! I recently graduated and I focus on web development.',
          'I currently work in operations and enjoy organizing team projects.',
        ],
        keyWords: ['experience', 'work', 'graduate', 'focus', 'enjoy', 'currently', 'role'],
        tip: 'Rumus cepat: "I currently work as/in [bidang] and I enjoy [keahlian]."',
      },
      {
        prompt: 'Great background! What would you say is your biggest strength at work?',
        indonesianCue: 'Sebutkan satu kelebihanmu beserta contoh singkat.',
        templates: [
          'My biggest strength is staying calm and organized under tight deadlines.',
          'I learn quickly and communicate clearly with my team.',
          'I pay close attention to details so there are fewer mistakes.',
        ],
        keyWords: ['strength', 'calm', 'learn', 'team', 'detail', 'communicate', 'organized', 'problem'],
        tip: 'Mulai dengan "My biggest strength is..." atau "I am good at [verb-ing]".',
      },
      {
        prompt: 'That is very helpful. Why are you interested in joining our team?',
        indonesianCue: 'Jelaskan alasan ketertarikanmu pada posisi/tim tersebut.',
        templates: [
          'I want to grow my skills and contribute to international projects.',
          'I like your products and I want to learn from an experienced team.',
          'This role matches my skills and helps me take the next step in my career.',
        ],
        keyWords: ['grow', 'learn', 'team', 'product', 'skill', 'career', 'contribute', 'role'],
        tip: 'Hubungkan tujuanmu dengan manfaat bagi tim: "I want to grow and contribute to..."',
      },
      {
        prompt: 'Before we wrap up, do you have any questions for me about the role?',
        indonesianCue: 'Ajukan satu pertanyaan balik untuk pewawancara.',
        templates: [
          'Yes! What does a typical day look like in this role?',
          'Could you tell me more about the team I will work with?',
          'What is the next step in the hiring process?',
        ],
        keyWords: ['what', 'how', 'could', 'team', 'day', 'next', 'step', 'process'],
        tip: 'Bertanya balik menunjukkan antusiasme. Contoh klasik: "What is the next step in the process?"',
      },
    ],
  },
  {
    id: 'bandara',
    title: 'Di Bandara',
    shortTitle: 'Bandara',
    subtitle: 'Check-in tiket, titip bagasi, pilih kursi, dan cari gerbang keberangkatan.',
    difficulty: 'A2',
    goal: 'Menyelesaikan proses check-in dan memahami info gerbang serta waktu boarding.',
    apiScenario:
      'Roleplay at an airport check-in counter. You are an airline check-in agent and the user is a traveler. Goal: check passport/destination, confirm baggage and seat preference, and give gate/boarding info.',
    openingReply:
      'Good morning! Welcome to the check-in desk. Where are you flying to today, and may I see your passport?',
    openingHint:
      'Sebutkan kota tujuanmu dan serahkan paspor dengan kalimat "Here is my passport."',
    starters: [
      'Good morning! I am flying to Singapore. Here is my passport.',
      'Hi, I am checking in for my flight to Tokyo.',
      'Hello! Here is my passport and booking code.',
    ],
    accent: 'sky',
    iconName: 'Plane',
    guidedSteps: [
      {
        prompt: 'Good morning! Where are you flying to today, and may I see your passport?',
        indonesianCue: 'Sebutkan tujuan penerbangan dan tunjukkan paspor.',
        templates: [
          'Good morning! I am flying to Singapore. Here is my passport.',
          'Hi, I am checking in for my flight to Bangkok. Here you go.',
          'Hello! I am going to Kuala Lumpur today.',
        ],
        keyWords: ['flying', 'flight', 'passport', 'here', 'going', 'check'],
        tip: 'Pakai "I am flying to [kota]" dan "Here is my passport."',
      },
      {
        prompt: 'Thank you. Do you have any bags to check in today, or just carry-on?',
        indonesianCue: 'Beritahu jumlah koper bagasi atau kabin saja.',
        templates: [
          'I have one suitcase to check in and one backpack.',
          'Just one carry-on bag today.',
          'Yes, I have one checked bag. Should I put it on the scale?',
        ],
        keyWords: ['one', 'two', 'bag', 'suitcase', 'carry-on', 'backpack', 'just', 'check'],
        tip: '"Checked bag" = bagasi masuk pesawat, "Carry-on" = tas kabin.',
      },
      {
        prompt: 'Would you prefer a window seat or an aisle seat?',
        indonesianCue: 'Pilih kursi dekat jendela (window) atau lorong (aisle).',
        templates: [
          'A window seat, please, if it is available.',
          'I prefer an aisle seat, please.',
          'Either one is fine, thank you.',
        ],
        keyWords: ['window', 'aisle', 'seat', 'prefer', 'please', 'either'],
        tip: 'Ucapkan "aisle" seperti "ail" (huruf s tidak dibaca).',
      },
      {
        prompt: 'Here is your boarding pass. Your flight boards at Gate B12 at 10:30. Do you need directions?',
        indonesianCue: 'Konfirmasi gerbang atau tanyakan arah ke gate.',
        templates: [
          'Thank you! Could you tell me how to get to Gate B12?',
          'Got it, Gate B12 at 10:30. Where is the security check?',
          'Thanks a lot! Is the gate far from here?',
        ],
        keyWords: ['gate', 'where', 'how', 'security', 'thank', 'far', 'direction'],
        tip: 'Gunakan "Could you tell me how to get to..." untuk bertanya arah dengan sopan.',
      },
    ],
  },
  {
    id: 'dokter',
    title: 'Periksa ke Dokter',
    shortTitle: 'Dokter',
    subtitle: 'Jelaskan keluhan ringan, sejak kapan dirasakan, dan tanya aturan minum obat.',
    difficulty: 'A2',
    goal: 'Menjelaskan gejala fisik sederhana dan memastikan cara penggunaan obat.',
    apiScenario:
      'Roleplay at a medical clinic. You are a kind general doctor and the user is a patient with mild symptoms (e.g., cold, headache, stomachache). Goal: ask about symptoms, duration, allergies, and give simple care advice.',
    openingReply:
      'Hello, please have a seat. What brings you to the clinic today?',
    openingHint:
      'Jelaskan keluhanmu dengan "I have a..." (misalnya headache, fever, sore throat, cough).',
    starters: [
      'Hi Doctor, I have had a sore throat and a mild fever.',
      'I have a headache and feel very tired since yesterday.',
      'My stomach hurts after I ate spicy food.',
    ],
    accent: 'coral',
    iconName: 'Stethoscope',
    guidedSteps: [
      {
        prompt: 'Hello, please have a seat. What brings you to the clinic today?',
        indonesianCue: 'Sebutkan keluhan utama yang kamu rasakan.',
        templates: [
          'Hi Doctor, I have a sore throat and a cough.',
          'I have a headache and a mild fever.',
          'My stomach hurts and I feel dizzy.',
        ],
        keyWords: ['headache', 'fever', 'cough', 'throat', 'stomach', 'pain', 'hurt', 'dizzy', 'sick'],
        tip: 'Gunakan "I have a [gejala]" (a fever, a cough, a sore throat).',
      },
      {
        prompt: 'I see. How long have you felt like this?',
        indonesianCue: 'Beritahu sudah berapa hari atau sejak kapan keluhan muncul.',
        templates: [
          'It started two days ago.',
          'Since yesterday morning.',
          'For about three days now.',
        ],
        keyWords: ['since', 'days', 'yesterday', 'ago', 'morning', 'night', 'for', 'week'],
        tip: 'Pakai "Since [waktu mulai]" (since yesterday) atau "For [durasi]" (for two days).',
      },
      {
        prompt: 'Do you have any medicine allergies, or are you taking any medicine right now?',
        indonesianCue: 'Jawab ada atau tidaknya alergi obat.',
        templates: [
          'No, I do not have any allergies.',
          'I took some paracetamol last night, and I have no allergies.',
          'Yes, I am allergic to penicillin.',
        ],
        keyWords: ['no', 'yes', 'allergy', 'allergies', 'allergic', 'medicine', 'took', 'paracetamol'],
        tip: 'Untuk mengatakan tidak punya alergi: "I do not have any allergies."',
      },
      {
        prompt: 'Alright, I will prescribe simple medicine for three days. Please rest and drink warm water. Any questions?',
        indonesianCue: 'Tanyakan aturan minum obat (sebelum/sesudah makan).',
        templates: [
          'Should I take the medicine before or after meals?',
          'How many times a day should I take this?',
          'Thank you, Doctor. Can I still go to work tomorrow?',
        ],
        keyWords: ['before', 'after', 'meal', 'eat', 'times', 'day', 'take', 'thank'],
        tip: '"Before meals" = sebelum makan, "After meals" = sesudah makan.',
      },
    ],
  },
  {
    id: 'perkenalan',
    title: 'Perkenalan Teman Baru',
    shortTitle: 'Perkenalan',
    subtitle: 'Obrolan santai saat bertemu orang baru dari luar negeri di acara atau komunitas.',
    difficulty: 'A1',
    goal: 'Memperkenalkan diri, asal kota, minat, dan bertanya balik agar obrolan mengalir.',
    apiScenario:
      'Roleplay meeting a new friendly international acquaintance at a community meetup. Goal: exchange names, where you are from, hobbies, and keep a warm back-and-forth conversation.',
    openingReply:
      'Hey there! Nice to meet you! I am Lino. Is this your first time at this meetup?',
    openingHint:
      'Sapa balik, sebutkan namamu, dan jawab apakah ini pertama kalinya kamu datang.',
    starters: [
      'Hi Lino! Nice to meet you too. Yes, this is my first time here.',
      'Hello! I am from Indonesia. Happy to meet new friends here.',
      'Hey! Nice to meet you. What brought you to this event?',
    ],
    accent: 'emerald',
    iconName: 'HandHeart',
    guidedSteps: [
      {
        prompt: 'Hey there! Nice to meet you! I am Lino. Is this your first time here?',
        indonesianCue: 'Balas sapaan dan perkenalkan dirimu.',
        templates: [
          'Hi Lino! Nice to meet you too. Yes, it is my first time here.',
          'Hello! Glad to meet you. I just joined this community.',
          'Hey! Nice to meet you. I came here to practice English.',
        ],
        keyWords: ['hi', 'hello', 'nice', 'meet', 'first', 'time', 'name', 'from'],
        tip: 'Balas selalu dengan "Nice to meet you too!" agar terdengar akrab.',
      },
      {
        prompt: 'Welcome! Where are you from, and what do you do?',
        indonesianCue: 'Ceritakan asal kota/negara dan kesibukanmu.',
        templates: [
          'I am from Indonesia, and I work in an office.',
          'I live in Jakarta and I am a university student.',
          'I am from Bandung. I work as a designer.',
        ],
        keyWords: ['from', 'indonesia', 'live', 'work', 'student', 'city', 'jakarta', 'bandung'],
        tip: '"I am from [tempat]" untuk asal, "I live in [kota]" untuk tempat tinggal.',
      },
      {
        prompt: 'Cool! What hobbies or topics do you enjoy talking about?',
        indonesianCue: 'Bagikan satu hobi dan tanya balik lawan bicaramu.',
        templates: [
          'I love food, movies, and traveling. How about you?',
          'I enjoy photography and coffee. What about you?',
          'I like playing badminton on weekends. Do you like sports?',
        ],
        keyWords: ['love', 'like', 'enjoy', 'hobby', 'movie', 'food', 'music', 'how about', 'what about'],
        tip: 'Tambahkan "How about you?" di akhir kalimat supaya obrolan terus berjalan!',
      },
    ],
  },
  {
    id: 'telepon',
    title: 'Menelepon & Buat Janji',
    shortTitle: 'Telepon',
    subtitle: 'Buat janji temu, minta pengulangan kalau kurang jelas, dan konfirmasi jam.',
    difficulty: 'A2',
    goal: 'Membuat atau mengubah jadwal janji lewat telepon dan memastikan detail waktu.',
    apiScenario:
      'Roleplay a phone call to a service office or dental clinic. You are the receptionist and the user is calling to book or reschedule an appointment. Goal: confirm purpose, date/time, and repeat details clearly.',
    openingReply:
      'Hello, Sunny Clinic reception speaking. How can I help you today?',
    openingHint:
      'Sebutkan bahwa kamu ingin membuat atau memindahkan janji dengan "I would like to book/reschedule an appointment."',
    starters: [
      'Hello, I would like to book an appointment for this Friday.',
      'Hi, I am calling to reschedule my appointment.',
      'Good morning! Is there an available slot tomorrow afternoon?',
    ],
    accent: 'teal',
    iconName: 'PhoneCall',
    guidedSteps: [
      {
        prompt: 'Hello, Sunny Clinic reception speaking. How can I help you today?',
        indonesianCue: 'Sampaikan tujuan menelepon: buat janji atau ganti jadwal.',
        templates: [
          'Hello, I would like to book an appointment, please.',
          'Hi, I am calling to reschedule my appointment.',
          'Good morning! Do you have any open slots this week?',
        ],
        keyWords: ['book', 'appointment', 'reschedule', 'schedule', 'calling', 'slot'],
        tip: 'Di telepon, awali dengan "I am calling to..." atau "I would like to book...".',
      },
      {
        prompt: 'Sure! We have openings on Thursday at 2 PM or Friday at 10 AM. Which one works for you?',
        indonesianCue: 'Pilih jadwal yang cocok atau minta waktu lain.',
        templates: [
          'Friday at 10 AM works great for me.',
          'Thursday at 2 PM is good, thank you.',
          'Sorry, could you repeat the times? The line was a bit quiet.',
        ],
        keyWords: ['friday', 'thursday', 'works', 'good', 'repeat', 'pm', 'am', 'morning', 'afternoon'],
        tip: 'Kalau kurang jelas di telepon, jangan ragu bilang: "Sorry, could you repeat that, please?"',
      },
      {
        prompt: 'Great, I have booked that slot for you. Could you spell or confirm your name, please?',
        indonesianCue: 'Konfirmasi namamu dan pastikan kembali jadwalnya.',
        templates: [
          'Sure, my name is Budi. So it is Friday at 10 AM, right?',
          'Yes, it is under my name. Thank you for confirming!',
          'Got it! Do I need to bring anything?',
        ],
        keyWords: ['name', 'right', 'confirm', 'bring', 'thank', 'yes', 'sure'],
        tip: 'Akhiri dengan konfirmasi ulang: "So it is [hari] at [jam], right?"',
      },
    ],
  },
  {
    id: 'berbelanja',
    title: 'Berbelanja di Toko',
    shortTitle: 'Berbelanja',
    subtitle: 'Cari ukuran, tanya warna lain, coba di ruang pas, dan tanyakan harga.',
    difficulty: 'A1',
    goal: 'Menanyakan ukuran/warna barang, mencoba pakaian, dan memutuskan membeli atau tidak.',
    apiScenario:
      'Roleplay in a clothing store. You are a helpful shop assistant and the user is a shopper. Goal: help the customer find an item, check size/color, mention fitting room, and state price.',
    openingReply:
      'Hi there! Welcome to the store. Are you looking for anything specific today?',
    openingHint:
      'Bilang barang yang dicari ("I am looking for a jacket") atau bilang lihat-lihat dulu ("I am just looking, thanks").',
    starters: [
      'Hi! I am looking for a casual shirt in medium size.',
      'I am just looking around, thank you!',
      'Excuse me, do you have this jacket in another color?',
    ],
    accent: 'amber',
    iconName: 'ShoppingBag',
    guidedSteps: [
      {
        prompt: 'Hi there! Welcome to the store. Are you looking for anything specific today?',
        indonesianCue: 'Sebutkan barang yang kamu cari atau lihat-lihat dulu.',
        templates: [
          'Hi! I am looking for a simple jacket.',
          'Yes, I need a white t-shirt in size M.',
          'I am just browsing for now, thank you.',
        ],
        keyWords: ['looking', 'jacket', 'shirt', 'shoes', 'size', 'browsing', 'need', 'just'],
        tip: '"I am looking for..." = saya sedang mencari...; "I am just browsing" = cuma lihat-lihat.',
      },
      {
        prompt: 'We have that right over here! What size do you usually wear, and do you want to try it on?',
        indonesianCue: 'Sebutkan ukuran dan tanyakan ruang pas (fitting room).',
        templates: [
          'I usually wear medium. Where is the fitting room?',
          'Do you have this in large? I would like to try it on.',
          'Can I try this in blue, please?',
        ],
        keyWords: ['small', 'medium', 'large', 'size', 'try', 'fitting', 'color', 'blue', 'black'],
        tip: '"Try it on" = mencobanya (untuk pakaian/sepatu). "Fitting room" = ruang pas.',
      },
      {
        prompt: 'It fits really well! It is 25 dollars today with a 10% discount. Would you like to take it?',
        indonesianCue: 'Putuskan untuk membeli atau berpikir dulu dengan sopan.',
        templates: [
          'Yes, I will take it! Where is the cashier?',
          'It is nice, let me think about it first. Thank you!',
          'Can I pay with a debit card?',
        ],
        keyWords: ['take', 'buy', 'pay', 'card', 'cashier', 'think', 'thank', 'yes', 'no'],
        tip: 'Kalau jadi beli, frase paling natural adalah: "I will take it!"',
      },
    ],
  },
  {
    id: 'kantor',
    title: 'Update Kerja di Kantor',
    shortTitle: 'Kantor',
    subtitle: 'Beri laporan progres singkat, jelaskan kendala, dan minta kejelasan deadline.',
    difficulty: 'B1',
    goal: 'Menyampaikan status tugas saat ini, kendala yang dihadapi, dan langkah berikutnya.',
    apiScenario:
      'Roleplay a friendly daily standup or quick office check-in with a teammate/manager. Goal: let the user share a brief progress update, mention one small blocker or question, and confirm next steps/deadline.',
    openingReply:
      'Morning! Thanks for hopping on our quick check-in. How is your current task going?',
    openingHint:
      'Beritahu progresmu ("I finished...", "I am working on...") lalu sebutkan jika ada kendala.',
    starters: [
      'Morning! I finished the first draft and now I am checking the details.',
      'Hi! I am halfway done, but I have one quick question about the data.',
      'It is going well. I plan to send the report before 4 PM today.',
    ],
    accent: 'emerald',
    iconName: 'Building2',
    guidedSteps: [
      {
        prompt: 'Morning! Thanks for our quick check-in. How is your current task going?',
        indonesianCue: 'Laporkan bagian yang sudah selesai dan yang sedang dikerjakan.',
        templates: [
          'Morning! I finished the first part and now I am reviewing the numbers.',
          'It is going well. I am about 70% done with the report.',
          'I started working on the slides this morning.',
        ],
        keyWords: ['finished', 'done', 'working', 'report', 'draft', 'task', 'progress', 'started'],
        tip: 'Pola standup singkat: "I finished [A], and now I am working on [B]."',
      },
      {
        prompt: 'Sounds good! Are there any blockers or anything you need help with?',
        indonesianCue: 'Sebutkan kendala kecil atau bilang semua lancar.',
        templates: [
          'I am waiting for the updated file from the finance team.',
          'No blockers so far, just need a quick review before sending.',
          'Could you clarify the priority between these two tasks?',
        ],
        keyWords: ['waiting', 'blocker', 'help', 'clarify', 'review', 'file', 'no', 'need'],
        tip: '"Blocker" di kantor berarti kendala yang menahan pekerjaanmu.',
      },
      {
        prompt: 'Got it, I will follow up on that. When do you think you can share the next update?',
        indonesianCue: 'Sampaikan perkiraan waktu kirim atau deadline.',
        templates: [
          'I can share the updated version by 3 PM today.',
          'I will send it tomorrow morning once I get the data.',
          'Thanks! I will ping you as soon as it is ready.',
        ],
        keyWords: ['by', 'today', 'tomorrow', 'share', 'send', 'pm', 'morning', 'ready', 'update'],
        tip: 'Gunakan "by [jam/hari]" untuk batas waktu (contoh: "by 3 PM today").',
      },
    ],
  },
];

export function getScenarioById(id: ScenarioId): ScenarioDefinition {
  return SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];
}
