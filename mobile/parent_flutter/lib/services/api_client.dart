import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:uuid/uuid.dart';

import '../config/app_config.dart';

class ApiException implements Exception {
  final int? statusCode;
  final String message;
  final bool isNetworkError;
  final bool isUnauthorized;

  const ApiException(
    this.message, {
    this.statusCode,
    this.isNetworkError = false,
    this.isUnauthorized = false,
  });

  @override
  String toString() => message;
}

class HealthPingResult {
  final int clientRoundTripMs;
  final int? dbLatencyMs;
  final bool fcmConfigured;
  final String? fcmReason;
  final String status;

  const HealthPingResult({
    required this.clientRoundTripMs,
    this.dbLatencyMs,
    required this.fcmConfigured,
    this.fcmReason,
    required this.status,
  });
}

class ApiClient {
  static const _kAccessToken = 'rp_access_token';
  static const _kRefreshToken = 'rp_refresh_token';
  static const _kDeviceId = 'rp_device_id';
  static const _kInstallationId = 'rp_installation_id';
  static const _kUserName = 'rp_user_name';
  static const _kUserMode = 'rp_user_mode';
  static const _kCustomBaseUrl = 'rp_custom_api_base_url';

  final FlutterSecureStorage _secure = const FlutterSecureStorage();
  final http.Client _http = http.Client();
  final Uuid _uuid = const Uuid();

  String? _accessToken;
  String? _refreshToken;
  String? _deviceId;
  String? _installationId;
  String? _userName;
  String? _userMode;
  String? _customBaseUrl;

  Completer<bool>? _refreshCompleter;

  String get baseUrl {
    if (!kReleaseMode) {
      final custom = _customBaseUrl?.trim() ?? '';
      if (custom.isNotEmpty) {
        return custom.endsWith('/') ? custom.substring(0, custom.length - 1) : custom;
      }
    }
    return AppConfig.apiBaseUrl;
  }

  String? get userName => _userName;
  String? get userMode => _userMode;
  String? get customBaseUrl => _customBaseUrl;
  String? get accessToken => _accessToken;

  Future<void> init() async {
    final values = await _secure.readAll();
    _accessToken = values[_kAccessToken];
    _refreshToken = values[_kRefreshToken];
    _deviceId = values[_kDeviceId];
    _installationId = values[_kInstallationId];
    _userName = values[_kUserName];
    _userMode = values[_kUserMode];
    _customBaseUrl = values[_kCustomBaseUrl];
  }

  bool get hasSession =>
      (_accessToken != null && _accessToken!.isNotEmpty) ||
      (_refreshToken != null && _refreshToken!.isNotEmpty);

  Future<void> setCustomBaseUrl(String? url) async {
    final cleaned = url?.trim() ?? '';
    if (cleaned.isEmpty) {
      _customBaseUrl = null;
      await _secure.delete(key: _kCustomBaseUrl);
    } else {
      _customBaseUrl = cleaned;
      await _secure.write(key: _kCustomBaseUrl, value: cleaned);
    }
  }

  Future<String> getOrCreateInstallationId() async {
    if (_installationId != null && _installationId!.isNotEmpty) {
      return _installationId!;
    }
    final generated = _uuid.v4();
    _installationId = generated;
    await _secure.write(key: _kInstallationId, value: generated);
    return generated;
  }

  Future<Map<String, dynamic>> buildDevicePayload({String? pushToken}) async {
    final installationId = await getOrCreateInstallationId();
    return {
      'installation_id': installationId,
      'platform': Platform.isIOS ? 'ios' : 'android',
      'device_name': Platform.localHostname,
      'app_version': '1.0.3+4',
      'os_version': Platform.operatingSystemVersion,
      if (pushToken != null && pushToken.trim().isNotEmpty)
        'push_token': pushToken.trim(),
    };
  }

  Future<Map<String, dynamic>> loginStudent({
    required String admissionNo,
    required String dob,
    String? pushToken,
  }) async {
    final device = await buildDevicePayload(pushToken: pushToken);
    final res = await postJson(
      '/parent/mobile/login',
      {
        'admission_no': admissionNo.trim().toUpperCase(),
        'dob': dob.trim(),
        'device': device,
      },
      authenticated: false,
    );
    await _persistAuthSession(res);
    return res;
  }

  Future<Map<String, dynamic>> loginGuardian({
    required String username,
    required String password,
    String? pushToken,
  }) async {
    final device = await buildDevicePayload(pushToken: pushToken);
    final res = await postJson(
      '/parent/mobile/guardian/login',
      {
        'username': username.trim(),
        'password': password,
        'device': device,
      },
      authenticated: false,
    );
    await _persistAuthSession(res);
    return res;
  }

  Future<void> _persistAuthSession(Map<String, dynamic> payload) async {
    final accessToken = payload['access_token']?.toString() ?? '';
    final refreshToken = payload['refresh_token']?.toString() ?? '';
    final deviceId = payload['device_id']?.toString() ?? '';
    final user = payload['user'] as Map<String, dynamic>?;
    final name = user?['name']?.toString() ?? '';
    final mode = user?['mode']?.toString() ?? 'student';

    _accessToken = accessToken;
    _refreshToken = refreshToken;
    _deviceId = deviceId;
    _userName = name;
    _userMode = mode;

    await Future.wait([
      _secure.write(key: _kAccessToken, value: accessToken),
      _secure.write(key: _kRefreshToken, value: refreshToken),
      if (deviceId.isNotEmpty) _secure.write(key: _kDeviceId, value: deviceId),
      _secure.write(key: _kUserName, value: name),
      _secure.write(key: _kUserMode, value: mode),
    ]);
  }

  Future<bool> refreshAccessToken({String? pushToken}) async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }

    final completer = Completer<bool>();
    _refreshCompleter = completer;

    try {
      final deviceId = _deviceId ?? '';
      final refreshToken = _refreshToken ?? '';
      if (deviceId.isEmpty || refreshToken.isEmpty) {
        completer.complete(false);
        return false;
      }

      final uri = Uri.parse('$baseUrl/parent/mobile/refresh');
      final response = await _http
          .post(
            uri,
            headers: _defaultHeaders(),
            body: jsonEncode({
              'device_id': deviceId,
              'refresh_token': refreshToken,
              if (pushToken != null && pushToken.trim().isNotEmpty)
                'push_token': pushToken.trim(),
            }),
          )
          .timeout(AppConfig.requestTimeout);

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final data = _decodeJsonMap(response.body);
        final nextAccess = data['access_token']?.toString() ?? '';
        final nextRefresh = data['refresh_token']?.toString() ?? '';
        if (nextAccess.isNotEmpty && nextRefresh.isNotEmpty) {
          _accessToken = nextAccess;
          _refreshToken = nextRefresh;
          await Future.wait([
            _secure.write(key: _kAccessToken, value: nextAccess),
            _secure.write(key: _kRefreshToken, value: nextRefresh),
          ]);
          completer.complete(true);
          return true;
        }
      }

      if (response.statusCode == 401 || response.statusCode == 403) {
        await clearSession();
      }
      completer.complete(false);
      return false;
    } catch (_) {
      completer.complete(false);
      return false;
    } finally {
      _refreshCompleter = null;
    }
  }

  Future<void> registerDevicePushToken(String pushToken) async {
    if (!hasSession || pushToken.trim().isEmpty) return;
    final device = await buildDevicePayload(pushToken: pushToken);
    await postJson('/parent/devices', device);
  }

  Future<void> logout() async {
    final installationId = await getOrCreateInstallationId();
    if (hasSession) {
      try {
        await postJson('/parent/mobile/logout', {'installation_id': installationId});
      } catch (_) {
        // Best effort even if offline.
      }
    }
    await clearSession();
  }

  Future<void> clearSession() async {
    _accessToken = null;
    _refreshToken = null;
    _deviceId = null;
    _userName = null;
    _userMode = null;

    await Future.wait([
      _secure.delete(key: _kAccessToken),
      _secure.delete(key: _kRefreshToken),
      _secure.delete(key: _kDeviceId),
      _secure.delete(key: _kUserName),
      _secure.delete(key: _kUserMode),
    ]);
  }

  Future<HealthPingResult> pingHealth() async {
    final sw = Stopwatch()..start();
    final data = await getJson('/health', query: {'ping': 'true'}, authenticated: false);
    sw.stop();
    final fcm = (data['fcm'] as Map<String, dynamic>?) ?? const {};
    return HealthPingResult(
      clientRoundTripMs: sw.elapsedMilliseconds,
      dbLatencyMs: (data['db_latency_ms'] as num?)?.toInt(),
      fcmConfigured: fcm['configured'] == true,
      fcmReason: fcm['reason']?.toString(),
      status: (data['status'] ?? 'unknown').toString(),
    );
  }

  Future<Map<String, dynamic>> getJson(
    String path, {
    Map<String, String>? query,
    bool authenticated = true,
  }) {
    return _sendWithRetry(
      'GET',
      path,
      query: query,
      authenticated: authenticated,
    );
  }

  Future<Map<String, dynamic>> postJson(
    String path,
    Map<String, dynamic> body, {
    bool authenticated = true,
  }) {
    return _sendWithRetry(
      'POST',
      path,
      body: body,
      authenticated: authenticated,
    );
  }

  Future<Map<String, dynamic>> patchJson(
    String path,
    Map<String, dynamic> body, {
    bool authenticated = true,
  }) {
    return _sendWithRetry(
      'PATCH',
      path,
      body: body,
      authenticated: authenticated,
    );
  }

  Future<Map<String, dynamic>> deleteJson(
    String path, {
    bool authenticated = true,
  }) {
    return _sendWithRetry(
      'DELETE',
      path,
      authenticated: authenticated,
    );
  }

  Future<Map<String, dynamic>> _sendWithRetry(
    String method,
    String path, {
    Map<String, String>? query,
    Map<String, dynamic>? body,
    required bool authenticated,
    bool retriedAfterRefresh = false,
  }) async {
    final uri = Uri.parse('$baseUrl$path').replace(queryParameters: query);
    final headers = _defaultHeaders(
      accessToken: authenticated ? _accessToken : null,
    );

    late final http.Response response;
    try {
      if (method == 'GET') {
        response = await _http
            .get(uri, headers: headers)
            .timeout(AppConfig.requestTimeout);
      } else if (method == 'PATCH') {
        response = await _http
            .patch(
              uri,
              headers: headers,
              body: jsonEncode(body ?? const {}),
            )
            .timeout(AppConfig.requestTimeout);
      } else if (method == 'DELETE') {
        response = await _http
            .delete(uri, headers: headers)
            .timeout(AppConfig.requestTimeout);
      } else {
        response = await _http
            .post(
              uri,
              headers: headers,
              body: jsonEncode(body ?? const {}),
            )
            .timeout(AppConfig.requestTimeout);
      }
    } on SocketException {
      throw const ApiException(
        'No internet connection. Showing saved offline data.',
        isNetworkError: true,
      );
    } on TimeoutException {
      throw const ApiException(
        'Server timed out. Showing saved offline data.',
        isNetworkError: true,
      );
    } on http.ClientException catch (e) {
      throw ApiException(
        'Network error: ${e.message}',
        isNetworkError: true,
      );
    }

    if (response.statusCode == 401 && authenticated && !retriedAfterRefresh) {
      final refreshed = await refreshAccessToken();
      if (refreshed) {
        return _sendWithRetry(
          method,
          path,
          query: query,
          body: body,
          authenticated: true,
          retriedAfterRefresh: true,
        );
      }
      throw const ApiException(
        'Session expired. Please sign in again.',
        statusCode: 401,
        isUnauthorized: true,
      );
    }

    final decoded = _decodeJsonMap(response.body);
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return decoded;
    }

    final msg = decoded['error']?.toString() ??
        decoded['message']?.toString() ??
        'Request failed (${response.statusCode})';

    throw ApiException(
      msg,
      statusCode: response.statusCode,
      isUnauthorized: response.statusCode == 401,
    );
  }

  Map<String, String> _defaultHeaders({String? accessToken}) {
    return {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'Accept-Encoding': 'gzip',
      if (accessToken != null && accessToken.isNotEmpty)
        'Authorization': 'Bearer $accessToken',
    };
  }

  Map<String, dynamic> _decodeJsonMap(String raw) {
    if (raw.trim().isEmpty) return const {};
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>) return decoded;
      return const {};
    } catch (_) {
      return const {};
    }
  }
}
