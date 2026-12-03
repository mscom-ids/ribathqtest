import 'dart:async';
import 'dart:convert';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

class PushTapNavigation {
  final int tabIndex;
  final String? studentId;
  final String? month;
  final String type;

  const PushTapNavigation({
    required this.tabIndex,
    this.studentId,
    this.month,
    required this.type,
  });
}

@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  try {
    await Firebase.initializeApp();
  } catch (_) {
    // Background isolate continues gracefully if Firebase native config is absent.
  }
}

class PushNotificationService {
  static const AndroidNotificationChannel _channel = AndroidNotificationChannel(
    'ribath_parent_updates',
    'Student Updates',
    description: 'Attendance, leave movements, and finalized exam results',
    importance: Importance.high,
  );

  final FlutterLocalNotificationsPlugin _localNotifications =
      FlutterLocalNotificationsPlugin();
  final StreamController<PushTapNavigation> _tapController =
      StreamController<PushTapNavigation>.broadcast();

  final ValueNotifier<String?> currentToken = ValueNotifier<String?>(null);

  bool _initialized = false;
  bool isConfigured = false;
  String statusMessage = 'Checking Firebase config...';

  Stream<PushTapNavigation> get onNotificationTap => _tapController.stream;

  Future<void> initialize({
    required Future<void> Function(String token) onTokenAvailable,
    VoidCallback? onForegroundDataMessage,
  }) async {
    if (_initialized) return;
    _initialized = true;

    try {
      await _initLocalNotifications();
    } catch (_) {
      // Non-fatal if plugin channel unavailable during tests.
    }

    try {
      await Firebase.initializeApp();
    } catch (e) {
      isConfigured = false;
      statusMessage =
          'Add google-services.json (Android) / GoogleService-Info.plist (iOS) to activate FCM pushes.';
      debugPrint('PushNotificationService: Firebase not configured ($e)');
      return;
    }

    try {
      FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);
      final messaging = FirebaseMessaging.instance;

      await messaging.requestPermission(
        alert: true,
        badge: true,
        sound: true,
        provisional: false,
      );

      await messaging.setForegroundNotificationPresentationOptions(
        alert: true,
        badge: true,
        sound: true,
      );

      final token = await messaging.getToken();
      currentToken.value = token;
      isConfigured = true;
      statusMessage = token != null && token.isNotEmpty
          ? 'Connected & registered for alerts'
          : 'Firebase ready (waiting for device token)';

      if (token != null && token.isNotEmpty) {
        await onTokenAvailable(token);
      }

      messaging.onTokenRefresh.listen((newToken) async {
        currentToken.value = newToken;
        statusMessage = 'Connected & registered for alerts';
        if (newToken.isNotEmpty) {
          await onTokenAvailable(newToken);
        }
      });

      FirebaseMessaging.onMessage.listen((message) {
        _showForegroundBanner(message);
        onForegroundDataMessage?.call();
      });

      final initial = await messaging.getInitialMessage();
      if (initial != null) {
        _emitNavigationFromData(initial.data);
      }

      FirebaseMessaging.onMessageOpenedApp.listen((message) {
        _emitNavigationFromData(message.data);
      });
    } catch (e) {
      isConfigured = false;
      statusMessage = 'FCM setup error: $e';
      debugPrint('PushNotificationService error: $e');
    }
  }

  Future<void> _initLocalNotifications() async {
    const androidSettings =
        AndroidInitializationSettings('@mipmap/ic_launcher');
    const iosSettings = DarwinInitializationSettings();

    await _localNotifications.initialize(
      const InitializationSettings(android: androidSettings, iOS: iosSettings),
      onDidReceiveNotificationResponse: (details) {
        final payload = details.payload;
        if (payload == null || payload.isEmpty) return;
        try {
          final decoded = jsonDecode(payload);
          if (decoded is Map<String, dynamic>) {
            _emitNavigationFromData(decoded);
          }
        } catch (_) {
          // Ignore malformed local payload.
        }
      },
    );

    final androidPlugin =
        _localNotifications.resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin>();
    await androidPlugin?.createNotificationChannel(_channel);
  }

  Future<void> _showForegroundBanner(RemoteMessage message) async {
    final notification = message.notification;
    final title = notification?.title ?? message.data['title']?.toString();
    final body = notification?.body ?? message.data['body']?.toString();
    if (title == null && body == null) return;

    await _localNotifications.show(
      DateTime.now().millisecondsSinceEpoch ~/ 1000,
      title ?? 'Ribath Parent Portal',
      body ?? '',
      NotificationDetails(
        android: AndroidNotificationDetails(
          _channel.id,
          _channel.name,
          channelDescription: _channel.description,
          importance: Importance.high,
          priority: Priority.high,
        ),
        iOS: const DarwinNotificationDetails(),
      ),
      payload: jsonEncode(message.data),
    );
  }

  void _emitNavigationFromData(Map<String, dynamic> data) {
    final screen = (data['screen'] ?? '').toString().toLowerCase();
    final type = (data['type'] ?? '').toString().toLowerCase();
    final studentId = data['student_id']?.toString();
    final month = data['month']?.toString();

    int tabIndex = 0;
    if (screen == 'exams' || type == 'exam_finalized') {
      tabIndex = 3;
    } else if (screen == 'attendance' || type == 'attendance_marked') {
      tabIndex = 1;
    } else if (screen == 'hifz') {
      tabIndex = 2;
    } else if (screen == 'profile') {
      tabIndex = 4;
    }

    _tapController.add(
      PushTapNavigation(
        tabIndex: tabIndex,
        studentId: studentId,
        month: month,
        type: type,
      ),
    );
  }

  void dispose() {
    _tapController.close();
    currentToken.dispose();
  }
}
