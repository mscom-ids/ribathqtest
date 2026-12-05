import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../services/api_client.dart';
import '../services/parent_repository.dart';
import '../services/push_notification_service.dart';
import '../services/realtime_service.dart';
import '../widgets/status_widgets.dart';
import 'tabs/attendance_tab.dart';
import 'tabs/exams_tab.dart';
import 'tabs/hifz_tab.dart';
import 'tabs/home_tab.dart';
import 'tabs/leaves_tab.dart';
import 'tabs/profile_tab.dart';

class ParentShell extends StatefulWidget {
  final ParentRepository repository;
  final ApiClient apiClient;
  final PushNotificationService pushService;
  final RealtimeService realtimeService;
  final VoidCallback onSignedOut;

  const ParentShell({
    super.key,
    required this.repository,
    required this.apiClient,
    required this.pushService,
    required this.realtimeService,
    required this.onSignedOut,
  });

  @override
  State<ParentShell> createState() => _ParentShellState();
}

class _ParentShellState extends State<ParentShell> with WidgetsBindingObserver {
  int _tabIndex = 0;
  StreamSubscription<PushTapNavigation>? _tapSub;
  StreamSubscription<RealtimeUpdateEvent>? _realtimeSub;
  bool _handledExpiry = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.realtimeService.start();

    _tapSub = widget.pushService.onNotificationTap.listen((nav) {
      if (!mounted) return;
      if (nav.openProfile) {
        widget.repository.applyPushNavigation(nav);
        _openProfileScreen();
        return;
      }
      setState(() {
        _tabIndex = nav.tabIndex.clamp(0, 4);
      });
      widget.repository.applyPushNavigation(nav);
    });

    _realtimeSub = widget.realtimeService.onUpdate.listen((event) {
      if (!mounted) return;
      // Immediately refresh current data so UI updates live without manual refresh
      unawaited(widget.repository.refreshInBackground());

      final title = event.title?.trim();
      final body = event.body?.trim();
      if (title != null && title.isNotEmpty && body != null && body.isNotEmpty) {
        // Show local notification immediately if FCM isn't configured, or as a
        // safety fallback after 2.5s if a foreground FCM push didn't arrive first.
        if (!widget.pushService.isConfigured) {
          unawaited(
            widget.pushService.showLocalNotification(
              title: title,
              body: body,
              data: {
                'type': event.type,
                'screen': event.screen,
                'student_id': event.studentId,
                if (event.month != null) 'month': event.month,
              },
            ),
          );
        } else {
          Future<void>.delayed(const Duration(milliseconds: 2500), () {
            if (!mounted) return;
            if (widget.pushService
                .wasRecentlyReceivedViaFcm(event.type, event.studentId)) {
              return;
            }
            unawaited(
              widget.pushService.showLocalNotification(
                title: title,
                body: body,
                data: {
                  'type': event.type,
                  'screen': event.screen,
                  'student_id': event.studentId,
                  if (event.month != null) 'month': event.month,
                },
              ),
            );
          });
        }

        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              behavior: SnackBarBehavior.floating,
              content: Text('$title — $body'),
              action: SnackBarAction(
                label: 'View',
                onPressed: () {
                  if (!mounted) return;
                  if (event.opensProfile) {
                    widget.repository.applyPushNavigation(
                      PushTapNavigation(
                        tabIndex: 0,
                        studentId: event.studentId,
                        month: event.month,
                        type: event.type,
                        openProfile: true,
                      ),
                    );
                    _openProfileScreen();
                    return;
                  }
                  setState(() {
                    _tabIndex = event.tabIndex.clamp(0, 4);
                  });
                  widget.repository.applyPushNavigation(
                    PushTapNavigation(
                      tabIndex: event.tabIndex,
                      studentId: event.studentId,
                      month: event.month,
                      type: event.type,
                    ),
                  );
                },
              ),
            ),
          );
      }
    });

    widget.repository.addListener(_onRepoChanged);
    widget.pushService.currentToken.addListener(_onPushTokenChanged);
    unawaited(widget.repository.ensurePushTokenRegistered());
  }

  void _onPushTokenChanged() {
    if (!mounted || !widget.apiClient.hasSession) return;
    unawaited(widget.repository.ensurePushTokenRegistered());
  }

  Future<void> _handleManualRefresh() {
    widget.realtimeService.ensureConnected();
    return widget.repository.refreshInBackground();
  }

  void _openProfileScreen() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ProfileScreen(
          repository: widget.repository,
          apiClient: widget.apiClient,
          pushService: widget.pushService,
          realtimeService: widget.realtimeService,
          onSignedOut: () {
            widget.realtimeService.stop();
            widget.onSignedOut();
          },
        ),
      ),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && widget.apiClient.hasSession) {
      widget.realtimeService.ensureConnected();
      unawaited(widget.repository.refreshInBackground());
    }
  }

  void _onRepoChanged() {
    if (!mounted) return;
    if (widget.repository.sessionExpired && !_handledExpiry) {
      _handledExpiry = true;
      widget.realtimeService.stop();
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
              content: Text('Session expired. Please sign in again.')),
        );
        widget.onSignedOut();
      });
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _tapSub?.cancel();
    _realtimeSub?.cancel();
    widget.realtimeService.stop();
    widget.pushService.currentToken.removeListener(_onPushTokenChanged);
    widget.repository.removeListener(_onRepoChanged);
    super.dispose();
  }

  String _formatMonthLabel(String ym) {
    final parsed = DateTime.tryParse('$ym-01');
    if (parsed == null) return ym;
    return DateFormat('MMM yyyy').format(parsed);
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.repository,
      builder: (context, _) {
        final repo = widget.repository;
        final children = repo.children;
        final safeStudentId = children.isEmpty
            ? null
            : (children.any((c) => c.admNo == repo.selectedStudentId)
                ? repo.selectedStudentId
                : children.first.admNo);
        final months = ParentRepository.availableMonths();
        if (!months.contains(repo.selectedMonth)) {
          months.insert(0, repo.selectedMonth);
        }

        return Scaffold(
          backgroundColor: AppColors.surface,
          appBar: AppBar(
            backgroundColor: Colors.white,
            surfaceTintColor: Colors.white,
            elevation: 0,
            titleSpacing: 14,
            title: children.length > 1
                ? DropdownButtonHideUnderline(
                    child: DropdownButton<String>(
                      value: safeStudentId,
                      isDense: true,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontWeight: FontWeight.w800,
                        fontSize: 15.5,
                      ),
                      items: children
                          .map((c) => DropdownMenuItem<String>(
                                value: c.admNo,
                                child: Text('${c.name} (${c.admNo})'),
                              ))
                          .toList(),
                      onChanged: (val) {
                        if (val != null) repo.selectStudent(val);
                      },
                    ),
                  )
                : Text(
                    repo.activeChild?.name ?? 'Parent Portal',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontWeight: FontWeight.w800,
                      fontSize: 16.5,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
            actions: [
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: DropdownButtonHideUnderline(
                  child: DropdownButton<String>(
                    value: repo.selectedMonth,
                    isDense: true,
                    style: const TextStyle(
                      color: AppColors.emeraldDark,
                      fontWeight: FontWeight.w700,
                      fontSize: 13,
                    ),
                    items: months
                        .map((m) => DropdownMenuItem<String>(
                              value: m,
                              child: Text(_formatMonthLabel(m)),
                            ))
                        .toList(),
                    onChanged: (val) {
                      if (val != null) repo.selectMonth(val);
                    },
                  ),
                ),
              ),
              IconButton(
                onPressed: repo.isSyncingPriority
                    ? null
                    : _handleManualRefresh,
                icon: repo.isSyncingPriority
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.refresh_rounded),
                tooltip: 'Sync now',
              ),
              Padding(
                padding: const EdgeInsets.only(right: 10, left: 2),
                child: InkWell(
                  onTap: _openProfileScreen,
                  borderRadius: BorderRadius.circular(20),
                  child: Tooltip(
                    message: 'Student Profile & Settings',
                    child: StudentAvatar(
                      name: repo.profileData?.name ??
                          repo.activeChild?.name ??
                          'Parent',
                      photoUrl: repo.profileData?.photoUrl ??
                          repo.activeChild?.photoUrl,
                      apiBaseUrl: widget.apiClient.baseUrl,
                      size: 34,
                      borderColor: AppColors.emerald,
                      borderWidth: 1.5,
                    ),
                  ),
                ),
              ),
            ],
          ),
          body: Column(
            children: [
              SyncStatusStrip(
                isOffline: repo.isOffline,
                isSyncing:
                    repo.isSyncingPriority || repo.isPrefetchingSecondary,
                lastSyncedAt: repo.lastSyncedAt,
                error: repo.syncError,
                onRetry: _handleManualRefresh,
              ),
              const Divider(height: 1, color: AppColors.border),
              Expanded(
                child: IndexedStack(
                  index: _tabIndex,
                  children: [
                    HomeTab(
                      repository: repo,
                      onOpenExams: () => setState(() => _tabIndex = 3),
                      onOpenAttendance: () => setState(() => _tabIndex = 1),
                      onOpenLeaves: () => setState(() => _tabIndex = 4),
                      onOpenProfile: _openProfileScreen,
                    ),
                    AttendanceTab(repository: repo),
                    HifzTab(repository: repo),
                    ExamsTab(repository: repo),
                    LeavesTab(repository: repo),
                  ],
                ),
              ),
            ],
          ),
          bottomNavigationBar: NavigationBar(
            selectedIndex: _tabIndex,
            backgroundColor: Colors.white,
            indicatorColor: AppColors.emeraldSoft,
            onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
            destinations: const [
              NavigationDestination(
                icon: Icon(Icons.home_outlined),
                selectedIcon:
                    Icon(Icons.home_rounded, color: AppColors.emeraldDark),
                label: 'Home',
              ),
              NavigationDestination(
                icon: Icon(Icons.fact_check_outlined),
                selectedIcon: Icon(Icons.fact_check_rounded,
                    color: AppColors.emeraldDark),
                label: 'Attendance',
              ),
              NavigationDestination(
                icon: Icon(Icons.auto_stories_outlined),
                selectedIcon: Icon(Icons.auto_stories_rounded,
                    color: AppColors.emeraldDark),
                label: 'Hifz',
              ),
              NavigationDestination(
                icon: Icon(Icons.school_outlined),
                selectedIcon:
                    Icon(Icons.school_rounded, color: AppColors.emeraldDark),
                label: 'Exams',
              ),
              NavigationDestination(
                icon: Icon(Icons.event_note_outlined),
                selectedIcon: Icon(Icons.event_note_rounded,
                    color: AppColors.emeraldDark),
                label: 'Leaves',
              ),
            ],
          ),
        );
      },
    );
  }
}
