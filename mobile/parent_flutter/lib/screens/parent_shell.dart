import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../services/api_client.dart';
import '../services/parent_repository.dart';
import '../services/push_notification_service.dart';
import '../widgets/status_widgets.dart';
import 'tabs/attendance_tab.dart';
import 'tabs/exams_tab.dart';
import 'tabs/hifz_tab.dart';
import 'tabs/home_tab.dart';
import 'tabs/profile_tab.dart';

class ParentShell extends StatefulWidget {
  final ParentRepository repository;
  final ApiClient apiClient;
  final PushNotificationService pushService;
  final VoidCallback onSignedOut;

  const ParentShell({
    super.key,
    required this.repository,
    required this.apiClient,
    required this.pushService,
    required this.onSignedOut,
  });

  @override
  State<ParentShell> createState() => _ParentShellState();
}

class _ParentShellState extends State<ParentShell> {
  int _tabIndex = 0;
  StreamSubscription<PushTapNavigation>? _tapSub;
  bool _handledExpiry = false;

  @override
  void initState() {
    super.initState();
    _tapSub = widget.pushService.onNotificationTap.listen((nav) {
      if (!mounted) return;
      setState(() {
        _tabIndex = nav.tabIndex.clamp(0, 4);
      });
      widget.repository.applyPushNavigation(nav);
    });
    widget.repository.addListener(_onRepoChanged);
  }

  void _onRepoChanged() {
    if (!mounted) return;
    if (widget.repository.sessionExpired && !_handledExpiry) {
      _handledExpiry = true;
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
    _tapSub?.cancel();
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
                    : repo.refreshInBackground,
                icon: repo.isSyncingPriority
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.refresh_rounded),
                tooltip: 'Sync now',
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
                onRetry: repo.refreshInBackground,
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
                    ),
                    AttendanceTab(repository: repo),
                    HifzTab(repository: repo),
                    ExamsTab(repository: repo),
                    ProfileTab(
                      repository: repo,
                      apiClient: widget.apiClient,
                      pushService: widget.pushService,
                      onSignedOut: widget.onSignedOut,
                    ),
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
                selectedIcon: Icon(Icons.home_rounded, color: AppColors.emeraldDark),
                label: 'Home',
              ),
              NavigationDestination(
                icon: Icon(Icons.fact_check_outlined),
                selectedIcon: Icon(Icons.fact_check_rounded, color: AppColors.emeraldDark),
                label: 'Attendance',
              ),
              NavigationDestination(
                icon: Icon(Icons.auto_stories_outlined),
                selectedIcon: Icon(Icons.auto_stories_rounded, color: AppColors.emeraldDark),
                label: 'Hifz',
              ),
              NavigationDestination(
                icon: Icon(Icons.school_outlined),
                selectedIcon: Icon(Icons.school_rounded, color: AppColors.emeraldDark),
                label: 'Exams',
              ),
              NavigationDestination(
                icon: Icon(Icons.person_outline_rounded),
                selectedIcon: Icon(Icons.person_rounded, color: AppColors.emeraldDark),
                label: 'Profile',
              ),
            ],
          ),
        );
      },
    );
  }
}
