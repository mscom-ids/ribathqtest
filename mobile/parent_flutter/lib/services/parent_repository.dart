import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:intl/intl.dart';

import '../config/app_config.dart';
import '../models/parent_models.dart';
import '../storage/local_cache_db.dart';
import 'api_client.dart';
import 'push_notification_service.dart';

class ParentRepository extends ChangeNotifier {
  static const _metaSelectedStudent = 'selected_student_id';
  static const _metaSelectedMonth = 'selected_month';

  final ApiClient apiClient;
  final LocalCacheDb cacheDb;
  final PushNotificationService pushService;

  ParentRepository({
    required this.apiClient,
    required this.cacheDb,
    required this.pushService,
  });

  List<ChildSummary> children = const [];
  String? selectedStudentId;
  String selectedMonth = currentDefaultMonth();

  HomeSectionData? homeData;
  AssessmentData? assessmentData;
  AttendanceSectionData? attendanceData;
  HifzSectionData? hifzData;
  LeavesSectionData? leavesData;
  FinanceSectionData? financeData;
  DisciplineSectionData? disciplineData;
  List<ExamRecord> examsData = const [];
  List<StudentBadge> badgesData = const [];
  StudentProfileData? profileData;

  bool isHydratedFromCache = false;
  bool isSyncingPriority = false;
  bool isPrefetchingSecondary = false;
  bool isLoadingFinance = false;
  bool isLoadingDiscipline = false;
  bool isOffline = false;
  bool sessionExpired = false;
  String? syncError;
  DateTime? lastSyncedAt;

  int _syncGeneration = 0;
  String? _registeredPushToken;
  String? _financeFetchedStudentId;
  String? _disciplineFetchedStudentId;

  ChildSummary? get activeChild {
    if (children.isEmpty) return null;
    for (final c in children) {
      if (c.admNo == selectedStudentId) return c;
    }
    return children.first;
  }

  static String currentDefaultMonth() {
    final nowMonth = DateFormat('yyyy-MM').format(DateTime.now());
    return nowMonth.compareTo(AppConfig.firstReportMonth) < 0
        ? AppConfig.firstReportMonth
        : nowMonth;
  }

  static List<String> availableMonths() {
    final now = DateTime.now();
    final startParts = AppConfig.firstReportMonth.split('-');
    final start = DateTime(
      int.parse(startParts[0]),
      int.parse(startParts[1]),
      1,
    );
    var cursor = DateTime(now.year, now.month, 1);
    if (cursor.isBefore(start)) {
      return [AppConfig.firstReportMonth];
    }
    final list = <String>[];
    while (!cursor.isBefore(start) && list.length < 24) {
      list.add(DateFormat('yyyy-MM').format(cursor));
      cursor = DateTime(cursor.year, cursor.month - 1, 1);
    }
    return list;
  }

  /// Phase 1 (0ms Instant Open): loads saved SQLite snapshot immediately,
  /// then Phase 2 fetches the unified fast bundle (?view=quick) and assessment in parallel.
  Future<void> openInstantAndSync({
    String? overrideStudentId,
    String? overrideMonth,
  }) async {
    sessionExpired = false;
    await _hydrateFromLocalDb(
      overrideStudentId: overrideStudentId,
      overrideMonth: overrideMonth,
    );
    isHydratedFromCache = true;
    notifyListeners();

    await refreshInBackground();
  }

  Future<void> seedChildrenFromLogin(List<ChildSummary> incoming) async {
    if (incoming.isEmpty) return;
    children = incoming;
    selectedStudentId ??= incoming.first.admNo;
    await cacheDb.putChildren(incoming);
    if (selectedStudentId != null) {
      await cacheDb.setMeta(_metaSelectedStudent, selectedStudentId!);
    }
    notifyListeners();
  }

  Future<void> selectStudent(String admNo) async {
    final normalized = admNo.trim().toUpperCase();
    if (normalized.isEmpty || normalized == selectedStudentId) return;
    selectedStudentId = normalized;
    await cacheDb.setMeta(_metaSelectedStudent, normalized);
    await _loadSectionsFromCache(normalized, selectedMonth);
    notifyListeners();
    await refreshInBackground();
  }

  Future<void> selectMonth(String month) async {
    final trimmed = month.trim();
    if (trimmed.isEmpty || trimmed == selectedMonth) return;
    selectedMonth = trimmed;
    await cacheDb.setMeta(_metaSelectedMonth, trimmed);
    if (selectedStudentId != null) {
      await _loadSectionsFromCache(selectedStudentId!, trimmed);
    }
    notifyListeners();
    await refreshInBackground();
  }

  Future<void> applyPushNavigation(PushTapNavigation nav) async {
    var changed = false;
    if (nav.studentId != null && nav.studentId!.isNotEmpty) {
      final norm = nav.studentId!.trim().toUpperCase();
      if (children.any((c) => c.admNo == norm) && selectedStudentId != norm) {
        selectedStudentId = norm;
        await cacheDb.setMeta(_metaSelectedStudent, norm);
        changed = true;
      }
    }
    if (nav.month != null &&
        nav.month!.length == 7 &&
        nav.month != selectedMonth) {
      selectedMonth = nav.month!;
      await cacheDb.setMeta(_metaSelectedMonth, nav.month!);
      changed = true;
    }
    if (changed && selectedStudentId != null) {
      await _loadSectionsFromCache(selectedStudentId!, selectedMonth);
      notifyListeners();
      await refreshInBackground();
    }
  }

  Future<void> _hydrateFromLocalDb({
    String? overrideStudentId,
    String? overrideMonth,
  }) async {
    final cachedChildren = await cacheDb.getChildren();
    if (cachedChildren.isNotEmpty) {
      children = cachedChildren;
    }

    final savedStudent =
        overrideStudentId ?? await cacheDb.getMeta(_metaSelectedStudent);
    final savedMonth =
        overrideMonth ?? await cacheDb.getMeta(_metaSelectedMonth);

    if (savedMonth != null && savedMonth.isNotEmpty) {
      selectedMonth = savedMonth.compareTo(AppConfig.firstReportMonth) < 0
          ? AppConfig.firstReportMonth
          : savedMonth;
    }

    if (savedStudent != null &&
        savedStudent.isNotEmpty &&
        (children.isEmpty || children.any((c) => c.admNo == savedStudent))) {
      selectedStudentId = savedStudent;
    } else if (children.isNotEmpty) {
      selectedStudentId = children.first.admNo;
    }

    if (selectedStudentId != null && selectedStudentId!.isNotEmpty) {
      await _loadSectionsFromCache(selectedStudentId!, selectedMonth);
    }
  }

  Future<void> _loadSectionsFromCache(String studentId, String month) async {
    final results = await Future.wait([
      cacheDb.getAllSectionsForStudentMonth(studentId, month),
      cacheDb.getSection(studentId, 'global', 'finance'),
      cacheDb.getSection(studentId, 'global', 'discipline'),
    ]);
    final sections = results[0] as Map<String, CachedSectionRecord>;
    final cachedFinance = results[1] as CachedSectionRecord?;
    final cachedDiscipline = results[2] as CachedSectionRecord?;

    if (_financeFetchedStudentId != studentId) {
      _financeFetchedStudentId = null;
    }
    if (_disciplineFetchedStudentId != studentId) {
      _disciplineFetchedStudentId = null;
    }

    homeData = sections.containsKey('home')
        ? HomeSectionData.fromJson(sections['home']!.payload)
        : null;
    assessmentData = sections.containsKey('assessment')
        ? AssessmentData.fromJson(sections['assessment']!.payload)
        : null;
    attendanceData = sections.containsKey('attendance')
        ? AttendanceSectionData.fromJson(sections['attendance']!.payload)
        : null;
    hifzData = sections.containsKey('hifz')
        ? HifzSectionData.fromJson(sections['hifz']!.payload)
        : null;
    if (sections.containsKey('leaves')) {
      leavesData = LeavesSectionData.fromJson(sections['leaves']!.payload);
    } else if (sections.containsKey('home')) {
      leavesData = LeavesSectionData.fromJson(sections['home']!.payload);
    } else {
      leavesData = null;
    }
    if (sections.containsKey('exams')) {
      examsData = _parseExams(sections['exams']!.payload);
    } else {
      examsData = const [];
    }
    if (sections.containsKey('badges')) {
      badgesData = _parseBadges(sections['badges']!.payload);
    } else if (sections.containsKey('profile') &&
        sections['profile']!.payload['badges'] is List) {
      badgesData = _parseBadges(sections['profile']!.payload);
    } else {
      badgesData = const [];
    }
    profileData = sections.containsKey('profile')
        ? StudentProfileData.fromJson(
            (sections['profile']!.payload['student'] as Map<String, dynamic>?) ??
                const {},
          )
        : null;
    financeData = cachedFinance != null
        ? FinanceSectionData.fromJson(cachedFinance.payload)
        : null;
    disciplineData = cachedDiscipline != null
        ? DisciplineSectionData.fromJson(cachedDiscipline.payload)
        : null;

    DateTime? latest;
    for (final entry in sections.values) {
      if (latest == null || entry.updatedAt.isAfter(latest)) {
        latest = entry.updatedAt;
      }
    }
    if (cachedFinance != null &&
        (latest == null || cachedFinance.updatedAt.isAfter(latest))) {
      latest = cachedFinance.updatedAt;
    }
    if (cachedDiscipline != null &&
        (latest == null || cachedDiscipline.updatedAt.isAfter(latest))) {
      latest = cachedDiscipline.updatedAt;
    }
    lastSyncedAt = latest;
  }

  Future<void> refreshInBackground() async {
    if (!apiClient.hasSession) return;

    final generation = ++_syncGeneration;
    isSyncingPriority = true;
    syncError = null;
    notifyListeners();

    try {
      // Ensure we know the selected student first if login didn't seed children
      if (children.isEmpty || selectedStudentId == null) {
        final childrenPayload = await apiClient.getJson('/parent/children');
        if (generation != _syncGeneration) return;
        final rawList = (childrenPayload['students'] as List<dynamic>?) ?? const [];
        final parsed = rawList
            .whereType<Map<String, dynamic>>()
            .map(ChildSummary.fromJson)
            .toList();
        if (parsed.isNotEmpty) {
          children = parsed;
          if (selectedStudentId == null ||
              !children.any((c) => c.admNo == selectedStudentId)) {
            selectedStudentId = children.first.admNo;
            await cacheDb.setMeta(_metaSelectedStudent, selectedStudentId!);
          }
          await cacheDb.putChildren(parsed);
        }
      } else {
        unawaited(_refreshChildrenQuietly(generation));
      }

      final studentId = selectedStudentId;
      final month = selectedMonth;
      if (studentId == null || studentId.isEmpty) {
        isSyncingPriority = false;
        notifyListeners();
        return;
      }

      // Launch slower assessment & badges in parallel without blocking quick bundle!
      isPrefetchingSecondary = true;
      final assessmentFuture = _fetchAndCacheSectionSafe(
        studentId,
        month,
        'assessment',
        generation,
      );
      final badgesFuture = _fetchAndCacheSectionSafe(
        studentId,
        month,
        'badges',
        generation,
      );

      // Fetch unified quick bundle (home + attendance + hifz + exams + profile in ONE HTTP request!)
      final quickPayload = await apiClient.getJson(
        '/parent/dashboard',
        query: {
          'student_id': studentId,
          'month': month,
          'view': 'quick',
        },
      );
      if (generation != _syncGeneration) return;

      await _applyAndCacheQuickBundle(studentId, month, quickPayload);
      isOffline = false;
      lastSyncedAt = DateTime.now();
      isSyncingPriority = false;
      notifyListeners();

      unawaited(ensurePushTokenRegistered());

      await Future.wait([assessmentFuture, badgesFuture]);
      if (generation != _syncGeneration) return;
      isPrefetchingSecondary = false;
      lastSyncedAt = DateTime.now();
    } on ApiException catch (e) {
      if (generation != _syncGeneration) return;
      if (e.isUnauthorized) {
        sessionExpired = true;
      } else if (e.isNetworkError) {
        isOffline = true;
      }
      syncError = e.message;
    } catch (e) {
      if (generation != _syncGeneration) return;
      syncError = e.toString();
    } finally {
      if (generation == _syncGeneration) {
        isSyncingPriority = false;
        isPrefetchingSecondary = false;
        notifyListeners();
      }
    }
  }

  Future<void> _applyAndCacheQuickBundle(
    String studentId,
    String month,
    Map<String, dynamic> payload,
  ) async {
    if (selectedStudentId == studentId && selectedMonth == month) {
      homeData = HomeSectionData.fromJson(payload);
      attendanceData = AttendanceSectionData.fromJson(payload);
      hifzData = HifzSectionData.fromJson(payload);
      leavesData = LeavesSectionData.fromJson(payload);
      examsData = _parseExams(payload);
      profileData = StudentProfileData.fromJson(
        (payload['student'] as Map<String, dynamic>?) ?? const {},
      );
      _financeFetchedStudentId = null;
      _disciplineFetchedStudentId = null;
      if (financeData != null) {
        financeData = FinanceSectionData(
          summary: homeData!.financeSummary,
          obligations: financeData!.obligations,
          payments: financeData!.payments,
          paymentAccounts: financeData!.paymentAccounts,
        );
      }
      if (disciplineData != null) {
        disciplineData = DisciplineSectionData(
          summary: homeData!.disciplineSummary,
          incidents: disciplineData!.incidents,
        );
      }
    }

    await Future.wait([
      cacheDb.putSection(studentId, month, 'home', {
        'leave_days': payload['leave_days'],
        'leave_status': payload['leave_status'],
        'pending_leaves_count': payload['pending_leaves_count'],
        'finance_summary': payload['finance_summary'],
        'discipline_summary': payload['discipline_summary'],
        'exams': payload['exams'],
      }),
      cacheDb.putSection(studentId, month, 'attendance', {
        'attendance': payload['attendance'],
      }),
      cacheDb.putSection(studentId, month, 'hifz', {
        'hifz_report': payload['hifz_report'],
        'reports': payload['reports'],
      }),
      cacheDb.putSection(studentId, month, 'leaves', {
        'leave_days': payload['leave_days'],
        'leave_status': payload['leave_status'],
        'leaves': payload['leaves'],
      }),
      cacheDb.putSection(studentId, month, 'exams', {
        'exams': payload['exams'],
      }),
      cacheDb.putSection(studentId, month, 'profile', {
        'student': payload['student'],
      }),
    ]);
  }

  Future<void> _refreshChildrenQuietly(int generation) async {
    try {
      final childrenPayload = await apiClient.getJson('/parent/children');
      if (generation != _syncGeneration) return;
      final rawList = (childrenPayload['students'] as List<dynamic>?) ?? const [];
      final parsed = rawList
          .whereType<Map<String, dynamic>>()
          .map(ChildSummary.fromJson)
          .toList();
      if (parsed.isNotEmpty) {
        children = parsed;
        await cacheDb.putChildren(parsed);
        notifyListeners();
      }
    } catch (_) {
      // Quietly keep cached child list.
    }
  }

  Future<void> _fetchAndCacheSectionSafe(
    String studentId,
    String month,
    String view,
    int generation,
  ) async {
    try {
      await _fetchAndCacheSection(studentId, month, view, generation);
    } on ApiException catch (e) {
      if (e.isUnauthorized) {
        sessionExpired = true;
      } else if (e.isNetworkError) {
        isOffline = true;
      }
    } catch (_) {
      // Keep cached data if secondary assessment fails.
    }
  }

  Future<void> _fetchAndCacheSection(
    String studentId,
    String month,
    String view,
    int generation,
  ) async {
    final payload = await apiClient.getJson(
      '/parent/dashboard',
      query: {
        'student_id': studentId,
        'month': month,
        'view': view,
      },
    );
    if (generation != _syncGeneration) return;

    await cacheDb.putSection(studentId, month, view, payload);

    if (selectedStudentId != studentId || selectedMonth != month) return;

    switch (view) {
      case 'home':
        homeData = HomeSectionData.fromJson(payload);
        break;
      case 'assessment':
        assessmentData = AssessmentData.fromJson(payload);
        break;
      case 'attendance':
        attendanceData = AttendanceSectionData.fromJson(payload);
        break;
      case 'hifz':
        hifzData = HifzSectionData.fromJson(payload);
        break;
      case 'leaves':
        leavesData = LeavesSectionData.fromJson(payload);
        break;
      case 'exams':
        examsData = _parseExams(payload);
        break;
      case 'badges':
        badgesData = _parseBadges(payload);
        break;
      case 'profile':
        profileData = StudentProfileData.fromJson(
          (payload['student'] as Map<String, dynamic>?) ?? const {},
        );
        if (payload['badges'] is List) {
          badgesData = _parseBadges(payload);
        }
        break;
    }
    notifyListeners();
  }

  Future<void> fetchFinance({bool force = false}) async {
    final studentId = selectedStudentId;
    if (!apiClient.hasSession || studentId == null || studentId.isEmpty) {
      return;
    }
    if (!force &&
        financeData != null &&
        _financeFetchedStudentId == studentId) {
      return;
    }

    isLoadingFinance = true;
    notifyListeners();
    try {
      final payload = await apiClient.getJson(
        '/parent/dashboard',
        query: {
          'student_id': studentId,
          'month': selectedMonth,
          'view': 'finance',
        },
      );
      await cacheDb.putSection(studentId, 'global', 'finance', payload);
      if (selectedStudentId == studentId) {
        final parsed = FinanceSectionData.fromJson(payload);
        financeData = parsed;
        _financeFetchedStudentId = studentId;
        if (homeData != null) {
          homeData = HomeSectionData(
            leaveDays: homeData!.leaveDays,
            outsideLeaves: homeData!.outsideLeaves,
            onCampusLeaves: homeData!.onCampusLeaves,
            institutionalLeaves: homeData!.institutionalLeaves,
            pendingLeavesCount: homeData!.pendingLeavesCount,
            leaveStatus: homeData!.leaveStatus,
            financeSummary: parsed.summary,
            disciplineSummary: homeData!.disciplineSummary,
            recentExams: homeData!.recentExams,
          );
        }
        isOffline = false;
      }
    } on ApiException catch (e) {
      if (e.isUnauthorized) {
        sessionExpired = true;
      } else if (e.isNetworkError) {
        isOffline = true;
      }
    } catch (_) {
      // Preserve offline cache on error.
    } finally {
      isLoadingFinance = false;
      notifyListeners();
    }
  }

  Future<void> fetchDiscipline({bool force = false}) async {
    final studentId = selectedStudentId;
    if (!apiClient.hasSession || studentId == null || studentId.isEmpty) {
      return;
    }
    if (!force &&
        disciplineData != null &&
        _disciplineFetchedStudentId == studentId) {
      return;
    }

    isLoadingDiscipline = true;
    notifyListeners();
    try {
      final payload = await apiClient.getJson(
        '/parent/dashboard',
        query: {
          'student_id': studentId,
          'month': selectedMonth,
          'view': 'discipline',
        },
      );
      await cacheDb.putSection(studentId, 'global', 'discipline', payload);
      if (selectedStudentId == studentId) {
        final parsed = DisciplineSectionData.fromJson(payload);
        disciplineData = parsed;
        _disciplineFetchedStudentId = studentId;
        if (homeData != null) {
          homeData = HomeSectionData(
            leaveDays: homeData!.leaveDays,
            outsideLeaves: homeData!.outsideLeaves,
            onCampusLeaves: homeData!.onCampusLeaves,
            institutionalLeaves: homeData!.institutionalLeaves,
            pendingLeavesCount: homeData!.pendingLeavesCount,
            leaveStatus: homeData!.leaveStatus,
            financeSummary: homeData!.financeSummary,
            disciplineSummary: parsed.summary,
            recentExams: homeData!.recentExams,
          );
        }
        isOffline = false;
      }
    } on ApiException catch (e) {
      if (e.isUnauthorized) {
        sessionExpired = true;
      } else if (e.isNetworkError) {
        isOffline = true;
      }
    } catch (_) {
      // Preserve offline cache on error.
    } finally {
      isLoadingDiscipline = false;
      notifyListeners();
    }
  }

  Future<String> submitLeaveRequest({
    required DateTime start,
    required DateTime end,
    String? reason,
    String? reasonCategory,
    String? companionName,
    String? companionRelationship,
  }) async {
    final studentId = selectedStudentId;
    if (studentId == null || studentId.isEmpty) {
      throw const ApiException('No student selected.');
    }

    final res = await apiClient.postJson('/parent/leaves', {
      'student_id': studentId,
      'leave_type': 'out-campus',
      'start_datetime': start.toIso8601String(),
      'end_datetime': end.toIso8601String(),
      if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      if (reasonCategory != null && reasonCategory.trim().isNotEmpty)
        'reason_category': reasonCategory.trim(),
      if (companionName != null && companionName.trim().isNotEmpty)
        'companion_name': companionName.trim(),
      if (companionRelationship != null &&
          companionRelationship.trim().isNotEmpty)
        'companion_relationship': companionRelationship.trim(),
    });

    await refreshInBackground();
    return res['message']?.toString() ?? 'Leave request submitted.';
  }

  Future<String> updateLeaveRequest({
    required String leaveId,
    required DateTime start,
    required DateTime end,
    String? reason,
    String? reasonCategory,
    String? companionName,
    String? companionRelationship,
  }) async {
    final studentId = selectedStudentId;
    if (studentId == null || studentId.isEmpty) {
      throw const ApiException('No student selected.');
    }

    final res = await apiClient.patchJson('/parent/leaves/$leaveId', {
      'student_id': studentId,
      'start_datetime': start.toIso8601String(),
      'end_datetime': end.toIso8601String(),
      if (reason != null) 'reason': reason.trim(),
      if (reasonCategory != null) 'reason_category': reasonCategory.trim(),
      if (companionName != null) 'companion_name': companionName.trim(),
      if (companionRelationship != null)
        'companion_relationship': companionRelationship.trim(),
    });

    await refreshInBackground();
    return res['message']?.toString() ?? 'Leave request updated.';
  }

  Future<String> cancelLeaveRequest(String leaveId) async {
    final res = await apiClient.postJson('/parent/leaves/$leaveId/cancel', {});
    await refreshInBackground();
    return res['message']?.toString() ?? 'Leave request cancelled.';
  }

  Future<void> acknowledgeDisciplineNotice(
    String incidentId, {
    String? note,
  }) async {
    await apiClient.postJson('/parent/discipline/$incidentId/acknowledge', {
      if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
    });
    await fetchDiscipline(force: true);
    await refreshInBackground();
  }

  Future<void> ensurePushTokenRegistered() async {
    if (!apiClient.hasSession) return;
    final token = pushService.currentToken.value?.trim();
    if (token == null || token.isEmpty || token == _registeredPushToken) {
      return;
    }
    try {
      await apiClient.registerDevicePushToken(token);
      _registeredPushToken = token;
    } catch (_) {
      // Keeps _registeredPushToken unchanged so next refresh/reconnect retries.
    }
  }

  Future<void> signOut() async {
    await apiClient.logout();
    await cacheDb.clearAll();
    _registeredPushToken = null;
    children = const [];
    selectedStudentId = null;
    homeData = null;
    assessmentData = null;
    attendanceData = null;
    hifzData = null;
    leavesData = null;
    financeData = null;
    disciplineData = null;
    _financeFetchedStudentId = null;
    _disciplineFetchedStudentId = null;
    examsData = const [];
    badgesData = const [];
    profileData = null;
    isOffline = false;
    sessionExpired = false;
    syncError = null;
    lastSyncedAt = null;
    notifyListeners();
  }

  List<ExamRecord> _parseExams(Map<String, dynamic> payload) {
    final raw = (payload['exams'] as List<dynamic>?) ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(ExamRecord.fromJson)
        .toList();
  }

  List<StudentBadge> _parseBadges(Map<String, dynamic> payload) {
    final raw = (payload['badges'] as List<dynamic>?) ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(StudentBadge.fromJson)
        .toList();
  }
}
