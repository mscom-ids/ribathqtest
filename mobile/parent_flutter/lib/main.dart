import 'dart:async';

import 'package:flutter/material.dart';

import 'screens/login_screen.dart';
import 'screens/parent_shell.dart';
import 'services/api_client.dart';
import 'services/parent_repository.dart';
import 'services/push_notification_service.dart';
import 'services/realtime_service.dart';
import 'storage/local_cache_db.dart';
import 'widgets/status_widgets.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final cacheDb = LocalCacheDb();
  final apiClient = ApiClient();
  await Future.wait([cacheDb.init(), apiClient.init()]);

  final pushService = PushNotificationService();
  final realtimeService = RealtimeService(apiClient: apiClient);
  final repository = ParentRepository(
    apiClient: apiClient,
    cacheDb: cacheDb,
    pushService: pushService,
  );

  // Instant 0ms open: load cached SQLite snapshot before first frame if signed in.
  if (apiClient.hasSession) {
    unawaited(repository.openInstantAndSync());
  }

  // Initialize FCM push notifications asynchronously without blocking app startup.
  unawaited(
    pushService.initialize(
      onTokenAvailable: (_) async {
        await repository.ensurePushTokenRegistered();
      },
      onForegroundDataMessage: () {
        if (apiClient.hasSession) {
          unawaited(repository.refreshInBackground());
        }
      },
    ),
  );

  runApp(
    RibathParentApp(
      apiClient: apiClient,
      repository: repository,
      pushService: pushService,
      realtimeService: realtimeService,
    ),
  );
}

class RibathParentApp extends StatefulWidget {
  final ApiClient apiClient;
  final ParentRepository repository;
  final PushNotificationService pushService;
  final RealtimeService realtimeService;

  const RibathParentApp({
    super.key,
    required this.apiClient,
    required this.repository,
    required this.pushService,
    required this.realtimeService,
  });

  @override
  State<RibathParentApp> createState() => _RibathParentAppState();
}

class _RibathParentAppState extends State<RibathParentApp> {
  late bool _signedIn;

  @override
  void initState() {
    super.initState();
    _signedIn = widget.apiClient.hasSession;
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Ribathul Quran',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: AppColors.wine,
          primary: AppColors.wine,
          surface: AppColors.surface,
        ),
        scaffoldBackgroundColor: AppColors.surface,
        segmentedButtonTheme: SegmentedButtonThemeData(
          style: SegmentedButton.styleFrom(
            selectedBackgroundColor: AppColors.wineSoft,
            selectedForegroundColor: AppColors.wineDeep,
            foregroundColor: AppColors.textMuted,
            side: const BorderSide(color: Color(0xFFE5CDD3)),
          ),
        ),
      ),
      home: _signedIn
          ? ParentShell(
              repository: widget.repository,
              apiClient: widget.apiClient,
              pushService: widget.pushService,
              realtimeService: widget.realtimeService,
              onSignedOut: () => setState(() => _signedIn = false),
            )
          : LoginScreen(
              apiClient: widget.apiClient,
              repository: widget.repository,
              pushService: widget.pushService,
              onSignedIn: () => setState(() => _signedIn = true),
            ),
    );
  }
}
