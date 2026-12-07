import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../services/api_client.dart';
import '../services/parent_repository.dart';
import '../services/push_notification_service.dart';
import '../services/realtime_service.dart';
import '../widgets/status_widgets.dart';
import 'discipline_screen.dart';
import 'finance_screen.dart';
import 'more_hub_screen.dart';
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
      if (nav.openFinance) {
        widget.repository.applyPushNavigation(nav);
        _openFinanceScreen();
        return;
      }
      if (nav.openDiscipline) {
        widget.repository.applyPushNavigation(nav);
        _openDisciplineScreen();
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
      if (event.opensFinance) {
        unawaited(widget.repository.fetchFinance(force: true));
      } else if (event.opensDiscipline) {
        unawaited(widget.repository.fetchDiscipline(force: true));
      }

      final title = event.title?.trim();
      final body = event.body?.trim();
      if (title != null &&
          title.isNotEmpty &&
          body != null &&
          body.isNotEmpty) {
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
                  if (event.opensFinance) {
                    widget.repository.applyPushNavigation(
                      PushTapNavigation(
                        tabIndex: 0,
                        studentId: event.studentId,
                        month: event.month,
                        type: event.type,
                        openFinance: true,
                      ),
                    );
                    _openFinanceScreen();
                    return;
                  }
                  if (event.opensDiscipline) {
                    widget.repository.applyPushNavigation(
                      PushTapNavigation(
                        tabIndex: 0,
                        studentId: event.studentId,
                        month: event.month,
                        type: event.type,
                        openDiscipline: true,
                      ),
                    );
                    _openDisciplineScreen();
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

  void _openFinanceScreen() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => FinanceScreen(repository: widget.repository),
      ),
    );
  }

  void _openDisciplineScreen() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => DisciplineScreen(repository: widget.repository),
      ),
    );
  }

  void _openMoreHubScreen() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => MoreHubScreen(
          repository: widget.repository,
          onOpenLeaves: () => setState(() => _tabIndex = 4),
          onOpenProfile: _openProfileScreen,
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
          extendBody: true,
          appBar: AppBar(
            backgroundColor: Colors.white,
            surfaceTintColor: Colors.white,
            elevation: 0,
            titleSpacing: 12,
            title: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 28,
                    height: 28,
                    padding: const EdgeInsets.all(2.5),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF7F7F7),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(5),
                      child: Image.asset(
                        'assets/images/ribath_logo.png',
                        fit: BoxFit.contain,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  const Text(
                    'Ribathul Quran',
                    maxLines: 1,
                    softWrap: false,
                    style: TextStyle(
                      color: AppColors.wineDeep,
                      fontWeight: FontWeight.w800,
                      fontSize: 16.5,
                    ),
                  ),
                ],
              ),
            ),
            actions: [
              Padding(
                padding: const EdgeInsets.only(right: 2),
                child: DropdownButtonHideUnderline(
                  child: DropdownButton<String>(
                    value: repo.selectedMonth,
                    isDense: true,
                    style: const TextStyle(
                      color: AppColors.wine,
                      fontWeight: FontWeight.w700,
                      fontSize: 12.5,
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
                onPressed: repo.isSyncingPriority ? null : _handleManualRefresh,
                visualDensity: VisualDensity.compact,
                constraints: const BoxConstraints(minWidth: 36, minHeight: 36),
                padding: const EdgeInsets.all(6),
                icon: repo.isSyncingPriority
                    ? const SizedBox(
                        width: 17,
                        height: 17,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: AppColors.wine,
                        ),
                      )
                    : const Icon(
                        Icons.refresh_rounded,
                        size: 21,
                        color: AppColors.wineDeep,
                      ),
                tooltip: 'Sync now',
              ),
              Stack(
                clipBehavior: Clip.none,
                children: [
                  IconButton(
                    onPressed: _openMoreHubScreen,
                    visualDensity: VisualDensity.compact,
                    constraints:
                        const BoxConstraints(minWidth: 36, minHeight: 36),
                    padding: const EdgeInsets.all(6),
                    icon: const Icon(
                      Icons.more_vert_rounded,
                      size: 21,
                      color: AppColors.wineDeep,
                    ),
                    tooltip: 'More (Finance, Discipline, Profile)',
                  ),
                  if ((repo.homeData?.financeSummary.totalDue ?? 0) > 0 ||
                      (repo.homeData?.disciplineSummary.unreadCount ?? 0) > 0 ||
                      (repo.homeData?.pendingLeavesCount ?? 0) > 0)
                    Positioned(
                      right: 6,
                      top: 7,
                      child: Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          color: AppColors.danger,
                          shape: BoxShape.circle,
                          border: Border.all(color: Colors.white, width: 1.2),
                        ),
                      ),
                    ),
                ],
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
                      size: 32,
                      borderColor: AppColors.wine,
                      borderWidth: 1.5,
                    ),
                  ),
                ),
              ),
            ],
          ),
          body: Column(
            children: [
              if (children.length > 1)
                Container(
                  width: double.infinity,
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  decoration: const BoxDecoration(
                    color: AppColors.winePale,
                    border: Border(
                      top: BorderSide(color: AppColors.border),
                    ),
                  ),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.people_alt_outlined,
                        size: 16,
                        color: AppColors.wine,
                      ),
                      const SizedBox(width: 8),
                      const Text(
                        'Student:',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: AppColors.textMuted,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: DropdownButtonHideUnderline(
                          child: DropdownButton<String>(
                            value: safeStudentId,
                            isDense: true,
                            isExpanded: true,
                            style: const TextStyle(
                              color: AppColors.wineDeep,
                              fontWeight: FontWeight.w800,
                              fontSize: 13.5,
                            ),
                            items: children
                                .map((c) => DropdownMenuItem<String>(
                                      value: c.admNo,
                                      child: Text(
                                        '${c.name} (${c.admNo})',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ))
                                .toList(),
                            onChanged: (val) {
                              if (val != null) repo.selectStudent(val);
                            },
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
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
                      onOpenFinance: _openFinanceScreen,
                      onOpenDiscipline: _openDisciplineScreen,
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
          bottomNavigationBar: ParentBottomNavigation(
            selectedIndex: _tabIndex,
            onSelected: (idx) => setState(() => _tabIndex = idx),
          ),
        );
      },
    );
  }
}

class ParentBottomNavigation extends StatelessWidget {
  final int selectedIndex;
  final ValueChanged<int> onSelected;

  const ParentBottomNavigation({
    super.key,
    required this.selectedIndex,
    required this.onSelected,
  });

  static const _items = [
    (Icons.home_outlined, Icons.home_rounded, 'Home'),
    (Icons.fact_check_outlined, Icons.fact_check_rounded, 'Attendance'),
    (Icons.auto_stories_outlined, Icons.auto_stories_rounded, 'Hifz'),
    (Icons.school_outlined, Icons.school_rounded, 'Exams'),
    (Icons.event_note_outlined, Icons.event_note_rounded, 'Leaves'),
  ];

  @override
  Widget build(BuildContext context) {
    final textScaler = MediaQuery.textScalerOf(context).clamp(
      minScaleFactor: 0.85,
      maxScaleFactor: 1.15,
    );
    return SafeArea(
      top: false,
      child: Align(
        alignment: Alignment.bottomCenter,
        heightFactor: 1.0,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: Container(
              height: 56,
              padding: const EdgeInsets.all(5),
              decoration: BoxDecoration(
                gradient: AppColors.burgundyGradient,
                borderRadius: BorderRadius.circular(999),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x403A071B),
                    blurRadius: 16,
                    offset: Offset(0, 7),
                  ),
                ],
              ),
              child: Material(
                type: MaterialType.transparency,
                child: MediaQuery(
                  data: MediaQuery.of(context).copyWith(textScaler: textScaler),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: List.generate(_items.length, (index) {
                      final item = _items[index];
                      final active = selectedIndex == index;
                      final pillContent = AnimatedContainer(
                        duration: const Duration(milliseconds: 240),
                        curve: Curves.easeOutCubic,
                        padding: EdgeInsets.symmetric(
                          horizontal: active ? 13 : 0,
                        ),
                        decoration: BoxDecoration(
                          color:
                              active ? AppColors.winePale : Colors.transparent,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Center(
                          widthFactor: active ? 1.0 : null,
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: Alignment.center,
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                AnimatedSwitcher(
                                  duration: const Duration(milliseconds: 200),
                                  transitionBuilder: (child, animation) =>
                                      ScaleTransition(
                                    scale: animation,
                                    child: FadeTransition(
                                      opacity: animation,
                                      child: child,
                                    ),
                                  ),
                                  child: Icon(
                                    active ? item.$2 : item.$1,
                                    key: ValueKey('${item.$3}-$active'),
                                    size: 20,
                                    color: active
                                        ? AppColors.wineDeep
                                        : Colors.white.withValues(alpha: 0.82),
                                  ),
                                ),
                                AnimatedSwitcher(
                                  duration: const Duration(milliseconds: 220),
                                  switchInCurve: Curves.easeOutCubic,
                                  switchOutCurve: Curves.easeInCubic,
                                  transitionBuilder: (child, animation) =>
                                      FadeTransition(
                                    opacity: animation,
                                    child: SizeTransition(
                                      sizeFactor: animation,
                                      axis: Axis.horizontal,
                                      alignment: Alignment.centerLeft,
                                      child: child,
                                    ),
                                  ),
                                  child: active
                                      ? Padding(
                                          key: ValueKey(item.$3),
                                          padding:
                                              const EdgeInsets.only(left: 6),
                                          child: Text(
                                            item.$3,
                                            maxLines: 1,
                                            softWrap: false,
                                            style: const TextStyle(
                                              fontSize: 11.5,
                                              fontWeight: FontWeight.w800,
                                              color: AppColors.wineDeep,
                                            ),
                                          ),
                                        )
                                      : const SizedBox.shrink(
                                          key: ValueKey('empty'),
                                        ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      );

                      final tapTarget = ClipRRect(
                        borderRadius: BorderRadius.circular(999),
                        child: InkWell(
                          onTap: () => onSelected(index),
                          borderRadius: BorderRadius.circular(999),
                          child: pillContent,
                        ),
                      );

                      if (active) {
                        return tapTarget;
                      }
                      return Expanded(child: tapTarget);
                    }),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
