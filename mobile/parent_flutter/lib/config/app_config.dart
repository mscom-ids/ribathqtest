import 'dart:io';

import 'package:flutter/foundation.dart';

class AppConfig {
  static const String productionApiBaseUrl = 'https://api.ribathulquran.in/api';

  /// Pass a custom backend via:
  /// flutter run --dart-define=API_BASE_URL=https://api.ribathulquran.in/api
  /// Release builds automatically default to [productionApiBaseUrl].
  static String get apiBaseUrl {
    const defined = String.fromEnvironment('API_BASE_URL');
    if (defined.isNotEmpty) {
      return defined.endsWith('/') ? defined.substring(0, defined.length - 1) : defined;
    }
    if (kReleaseMode) {
      return productionApiBaseUrl;
    }
    if (Platform.isAndroid) {
      return 'http://10.0.2.2:5000/api';
    }
    return 'http://127.0.0.1:5000/api';
  }

  static const String firstReportMonth = '2026-06';
  static const Duration requestTimeout = Duration(seconds: 20);
}
