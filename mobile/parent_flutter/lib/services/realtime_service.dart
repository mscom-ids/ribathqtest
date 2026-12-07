import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'api_client.dart';

class RealtimeUpdateEvent {
  final String studentId;
  final String type;
  final String screen;
  final String? title;
  final String? body;
  final String? month;
  final DateTime timestamp;

  const RealtimeUpdateEvent({
    required this.studentId,
    required this.type,
    required this.screen,
    this.title,
    this.body,
    this.month,
    required this.timestamp,
  });

  bool get opensProfile =>
      screen.toLowerCase() == 'profile' || type.toLowerCase() == 'profile';
  bool get opensFinance =>
      screen.toLowerCase() == 'finance' || type.toLowerCase() == 'finance';
  bool get opensDiscipline =>
      screen.toLowerCase() == 'discipline' || type.toLowerCase() == 'discipline';

  int get tabIndex {
    final s = screen.toLowerCase();
    final t = type.toLowerCase();
    if (s == 'attendance' || t == 'attendance') return 1;
    if (s == 'hifz' || t == 'hifz') return 2;
    if (s == 'exams' || t == 'exam' || t == 'exam_finalized') return 3;
    if (s == 'leaves' || s == 'leave' || t == 'leave') return 4;
    return 0;
  }

  factory RealtimeUpdateEvent.fromJson(Map<String, dynamic> json) {
    return RealtimeUpdateEvent(
      studentId: (json['student_id'] ?? '').toString(),
      type: (json['type'] ?? 'refresh').toString(),
      screen: (json['screen'] ?? 'home').toString(),
      title: json['title']?.toString(),
      body: json['body']?.toString(),
      month: json['month']?.toString(),
      timestamp:
          DateTime.tryParse(json['timestamp']?.toString() ?? '') ??
              DateTime.now(),
    );
  }
}

class RealtimeService {
  final ApiClient apiClient;
  final StreamController<RealtimeUpdateEvent> _controller =
      StreamController<RealtimeUpdateEvent>.broadcast();

  final ValueNotifier<bool> isConnected = ValueNotifier<bool>(false);
  final ValueNotifier<String> connectionStatus =
      ValueNotifier<String>('Connecting...');

  http.Client? _streamClient;
  StreamSubscription<String>? _lineSub;
  Timer? _reconnectTimer;
  bool _running = false;
  int _attempt = 0;

  RealtimeService({required this.apiClient});

  Stream<RealtimeUpdateEvent> get onUpdate => _controller.stream;

  void start() {
    if (_running || !apiClient.hasSession) return;
    _running = true;
    _attempt = 0;
    unawaited(_connect());
  }

  void ensureConnected() {
    if (!_running) {
      start();
      return;
    }
    if (!isConnected.value && _streamClient == null) {
      _reconnectTimer?.cancel();
      unawaited(_connect());
    }
  }

  void stop() {
    _running = false;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _lineSub?.cancel();
    _lineSub = null;
    _streamClient?.close();
    _streamClient = null;
    isConnected.value = false;
    connectionStatus.value = 'Disconnected';
  }

  Future<void> _connect() async {
    if (!_running || !apiClient.hasSession) return;

    _lineSub?.cancel();
    _streamClient?.close();

    final client = http.Client();
    _streamClient = client;
    connectionStatus.value =
        _attempt == 0 ? 'Connecting live updates...' : 'Reconnecting live updates...';

    try {
      final token = apiClient.accessToken;
      final request = http.Request(
        'GET',
        Uri.parse('${apiClient.baseUrl}/parent/stream'),
      );
      request.headers.addAll({
        'Accept': 'text/event-stream',
        'Cache-Control': 'no-cache',
        if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
      });

      final response = await client.send(request);

      if (!_running) {
        client.close();
        return;
      }

      if (response.statusCode == 401) {
        client.close();
        _streamClient = null;
        isConnected.value = false;
        final refreshed = await apiClient.refreshAccessToken();
        if (refreshed && _running) {
          _scheduleReconnect(immediate: true);
        } else {
          connectionStatus.value = 'Session expired';
        }
        return;
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        client.close();
        _streamClient = null;
        isConnected.value = false;
        _scheduleReconnect();
        return;
      }

      _attempt = 0;
      isConnected.value = true;
      connectionStatus.value = 'Live real-time connected';

      String? currentEvent;
      final dataLines = <String>[];

      _lineSub = response.stream
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .listen(
        (line) {
          if (line.isEmpty) {
            if (dataLines.isNotEmpty) {
              final rawData = dataLines.join('\n');
              if (currentEvent == 'student_update') {
                try {
                  final decoded = jsonDecode(rawData);
                  if (decoded is Map<String, dynamic>) {
                    _controller.add(RealtimeUpdateEvent.fromJson(decoded));
                  }
                } catch (_) {
                  // Ignore malformed SSE JSON packet.
                }
              }
            }
            currentEvent = null;
            dataLines.clear();
            return;
          }

          if (line.startsWith(':')) return;
          if (line.startsWith('event:')) {
            currentEvent = line.substring(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.add(line.substring(5).trim());
          }
        },
        onError: (_) {
          isConnected.value = false;
          _streamClient?.close();
          _streamClient = null;
          _scheduleReconnect();
        },
        onDone: () {
          isConnected.value = false;
          _streamClient?.close();
          _streamClient = null;
          _scheduleReconnect();
        },
        cancelOnError: true,
      );
    } catch (_) {
      client.close();
      if (_streamClient == client) _streamClient = null;
      isConnected.value = false;
      _scheduleReconnect();
    }
  }

  void _scheduleReconnect({bool immediate = false}) {
    if (!_running || !apiClient.hasSession) return;
    _reconnectTimer?.cancel();
    if (!immediate) _attempt += 1;
    final delaySeconds = immediate ? 1 : [2, 4, 8, 15, 20][(_attempt - 1).clamp(0, 4)];
    connectionStatus.value = 'Reconnecting in ${delaySeconds}s...';
    _reconnectTimer = Timer(Duration(seconds: delaySeconds), () {
      unawaited(_connect());
    });
  }

  void dispose() {
    stop();
    _controller.close();
    isConnected.dispose();
    connectionStatus.dispose();
  }
}
