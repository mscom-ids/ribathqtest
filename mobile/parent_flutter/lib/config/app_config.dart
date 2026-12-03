import 'dart:io';

class AppConfig {
  /// Pass production HTTPS backend via:
  /// flutter run --dart-define=API_BASE_URL=https://api.yourdomain.com/api
  static String get apiBaseUrl {
    const defined = String.fromEnvironment('API_BASE_URL');
    if (defined.isNotEmpty) {
      return defined.endsWith('/') ? defined.substring(0, defined.length - 1) : defined;
    }
    if (Platform.isAndroid) {
      return 'http://10.0.2.2:5000/api';
    }
    return 'http://127.0.0.1:5000/api';
  }

  static const String firstReportMonth = '2026-06';
  static const Duration requestTimeout = Duration(seconds: 20);
}
