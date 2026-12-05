const Map<String, String> _surahArabicNames = {
  'Al-Fatiha': 'الفاتحة',
  'Al-Baqarah': 'البقرة',
  'Al-Imran': 'آل عمران',
  'An-Nisa': 'النساء',
  "Al-Ma'idah": 'المائدة',
  "Al-An'am": 'الأنعام',
  "Al-A'raf": 'الأعراف',
  'Al-Anfal': 'الأنفال',
  'At-Tawbah': 'التوبة',
  'Yunus': 'يونس',
  'Hud': 'هود',
  'Yusuf': 'يوسف',
  "Ar-Ra'd": 'الرعد',
  'Ibrahim': 'إبراهيم',
  'Al-Hijr': 'الحجر',
  'An-Nahl': 'النحل',
  'Al-Isra': 'الإسراء',
  'Al-Kahf': 'الكهف',
  'Maryam': 'مريم',
  'Ta-Ha': 'طه',
  'Al-Anbiya': 'الأنبياء',
  'Al-Hajj': 'الحج',
  "Al-Mu'minun": 'المؤمنون',
  'An-Nur': 'النور',
  'Al-Furqan': 'الفرقان',
  "Ash-Shu'ara": 'الشعراء',
  'An-Naml': 'النمل',
  'Al-Qasas': 'القصص',
  'Al-Ankabut': 'العنكبوت',
  'Ar-Rum': 'الروم',
  'Luqman': 'لقمان',
  'As-Sajdah': 'السجدة',
  'Al-Ahzab': 'الأحزاب',
  'Saba': 'سبأ',
  'Fatir': 'فاطر',
  'Ya-Sin': 'يس',
  'As-Saffat': 'الصافات',
  'Sad': 'ص',
  'Az-Zumar': 'الزمر',
  'Ghafir': 'غافر',
  'Fussilat': 'فصلت',
  'Ash-Shura': 'الشورى',
  'Az-Zukhruf': 'الزخرف',
  'Ad-Dukhan': 'الدخان',
  'Al-Jathiyah': 'الجاثية',
  'Al-Ahqaf': 'الأحقاف',
  'Muhammad': 'محمد',
  'Al-Fath': 'الفتح',
  'Al-Hujurat': 'الحجرات',
  'Qaf': 'ق',
  'Ad-Dhariyat': 'الذاريات',
  'At-Tur': 'الطور',
  'An-Najm': 'النجم',
  'Al-Qamar': 'القمر',
  'Ar-Rahman': 'الرحمن',
  "Al-Waqi'ah": 'الواقعة',
  'Al-Hadid': 'الحديد',
  'Al-Mujadila': 'المجادلة',
  'Al-Hashr': 'الحشر',
  'Al-Mumtahanah': 'الممتحنة',
  'As-Saff': 'الصف',
  "Al-Jumu'ah": 'الجمعة',
  'Al-Munafiqun': 'المنافقون',
  'At-Taghabun': 'التغابن',
  'At-Talaq': 'الطلاق',
  'At-Tahrim': 'التحريم',
  'Al-Mulk': 'الملك',
  'Al-Qalam': 'القلم',
  'Al-Haqqah': 'الحاقة',
  "Al-Ma'arij": 'المعارج',
  'Nuh': 'نوح',
  'Al-Jinn': 'الجن',
  'Al-Muzzammil': 'المزمل',
  'Al-Muddaththir': 'المدثر',
  'Al-Qiyamah': 'القيامة',
  'Al-Insan': 'الإنسان',
  'Al-Mursalat': 'المرسلات',
  'An-Naba': 'النبأ',
  "An-Nazi'at": 'النازعات',
  'Abasa': 'عبس',
  'At-Takwir': 'التكوير',
  'Al-Infitar': 'الانفطار',
  'Al-Mutaffifin': 'المطففين',
  'Al-Inshiqaq': 'الانشقاق',
  'Al-Buruj': 'البروج',
  'At-Tariq': 'الطارق',
  "Al-A'la": 'الأعلى',
  'Al-Ghashiyah': 'الغاشية',
  'Al-Fajr': 'الفجر',
  'Al-Balad': 'البلد',
  'Ash-Shams': 'الشمس',
  'Al-Layl': 'الليل',
  'Ad-Duha': 'الضحى',
  'Ash-Sharh': 'الشرح',
  'At-Tin': 'التين',
  'Al-Alaq': 'العلق',
  'Al-Qadr': 'القدر',
  'Al-Bayyinah': 'البينة',
  'Az-Zalzalah': 'الزلزلة',
  'Al-Adiyat': 'العاديات',
  "Al-Qari'ah": 'القارعة',
  'At-Takathur': 'التكاثر',
  'Al-Asr': 'العصر',
  'Al-Humazah': 'الهمزة',
  'Al-Fil': 'الفيل',
  'Quraysh': 'قريش',
  "Al-Ma'un": 'الماعون',
  'Al-Kawthar': 'الكوثر',
  'Al-Kafirun': 'الكافرون',
  'An-Nasr': 'النصر',
  'Al-Masad': 'المسد',
  'Al-Ikhlas': 'الإخلاص',
  'Al-Falaq': 'الفلق',
  'An-Nas': 'الناس',
};

final Map<String, String> _surahLowerLookup = {
  for (final e in _surahArabicNames.entries) e.key.toLowerCase(): e.value,
};

const _arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

String toArabicNum(Object? value) {
  if (value == null) return '؟';
  return value.toString().replaceAllMapped(
        RegExp(r'\d'),
        (m) => _arabicDigits[int.parse(m.group(0)!)],
      );
}

String getArabicSurahName(String? name) {
  if (name == null || name.trim().isEmpty) return '';
  final trimmed = name.trim();
  return _surahArabicNames[trimmed] ??
      _surahLowerLookup[trimmed.toLowerCase()] ??
      trimmed;
}

/// Converts backend weekly Hifz display strings (e.g. "Al-Hijr 1-15", "Juz 3 1st Half")
/// into Arabic RTL pill labels matching the web Parent Portal.
String formatWeeklyHifzEntry(String entry) {
  final trimmed = entry.trim();
  if (trimmed.isEmpty) return '—';
  if (trimmed == 'Recorded') return 'مُسجّل';

  final juzMatch = RegExp(r'^Juz (\d+|-)(?: (.+))?$').firstMatch(trimmed);
  if (juzMatch != null) {
    final j = toArabicNum(juzMatch.group(1));
    final portion = (juzMatch.group(2) ?? '').trim();
    if (portion.isEmpty) return 'جزء $j';
    if (portion.toLowerCase() == 'full') return 'جزء $j كامل';

    final qMatch = RegExp(r'q(\d)', caseSensitive: false).firstMatch(portion);
    if (qMatch != null) {
      return 'جزء $j ربع ${toArabicNum(qMatch.group(1))}';
    }

    final halfAfter = RegExp(
      r'half\s*(\d)',
      caseSensitive: false,
    ).firstMatch(portion);
    if (halfAfter != null) {
      return 'جزء $j نصف ${toArabicNum(halfAfter.group(1))}';
    }

    final halfMatch = RegExp(
      r'(\d)(?:st|nd|rd|th)?\s*half',
      caseSensitive: false,
    ).firstMatch(portion);
    if (halfMatch != null) {
      return 'جزء $j نصف ${toArabicNum(halfMatch.group(1))}';
    }

    return 'جزء $j $portion';
  }

  final pagesMatch = RegExp(r'^Pages (\d+)-(\d+)$').firstMatch(trimmed);
  if (pagesMatch != null) {
    return 'ص ${toArabicNum(pagesMatch.group(1))} - ${toArabicNum(pagesMatch.group(2))}';
  }

  final versesMatch = RegExp(r'^(.+) (\d+)-(\d+)$').firstMatch(trimmed);
  if (versesMatch != null) {
    final surah = getArabicSurahName(versesMatch.group(1));
    final startV = toArabicNum(versesMatch.group(2));
    final endV = toArabicNum(versesMatch.group(3));
    return '$surah $startV - $endV';
  }

  return trimmed;
}
