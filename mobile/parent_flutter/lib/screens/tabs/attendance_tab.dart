import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../models/parent_models.dart';
import '../../services/parent_repository.dart';
import '../../widgets/status_widgets.dart';

class AttendanceTab extends StatefulWidget {
  final ParentRepository repository;
  const AttendanceTab({super.key, required this.repository});

  @override
  State<AttendanceTab> createState() => _AttendanceTabState();
}

class _AttendanceTabState extends State<AttendanceTab> {
  String? _selectedSessionKey;

  static String _sessionKey({required String session, required String classType}) =>
      '${classType.toLowerCase()}::${session.trim().toLowerCase()}';

  static String _dateLabel(String value) {
    final parsed = DateTime.tryParse(value);
    return parsed == null ? value : DateFormat('dd/MM/yyyy').format(parsed);
  }

  static (Color bg, Color fg) _statusColors(String status) {
    switch (status.toLowerCase()) {
      case 'present':
        return (const Color(0xFFE4F5EC), const Color(0xFF238451));
      case 'late':
        return (const Color(0xFFFFF1D8), const Color(0xFFAA6800));
      case 'absent':
      case 'outside':
      case 'leave':
        return (const Color(0xFFFFE9E7), const Color(0xFFB53D38));
      case 'cancelled':
        return (const Color(0xFFF1F3F5), const Color(0xFF68737D));
      default:
        return (const Color(0xFFEAF0F5), const Color(0xFF506477));
    }
  }

  @override
  Widget build(BuildContext context) {
    final rootAtt = widget.repository.attendanceData;
    final sessions = rootAtt?.sessions ?? const <AttendanceSessionRow>[];
    AttendanceSessionRow? selectedSession;
    for (final session in sessions) {
      if (_sessionKey(session: session.session, classType: session.classType) ==
          _selectedSessionKey) {
        selectedSession = session;
        break;
      }
    }
    selectedSession ??= sessions.isEmpty ? null : sessions.first;
    final selectedKey = selectedSession == null
        ? ''
        : _sessionKey(
            session: selectedSession.session,
            classType: selectedSession.classType,
          );
    final selectedEntries = rootAtt?.daily
            .expand((day) => day.sessions
                .where((session) =>
                    _sessionKey(
                      session: session.session,
                      classType: session.classType,
                    ) ==
                    selectedKey)
                .map((session) => _AttendanceEntry(day.date, session)))
            .toList() ??
        const <_AttendanceEntry>[];

    return RefreshIndicator(
      onRefresh: widget.repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 100),
        children: [
          if (rootAtt == null)
            const EmptySectionCard(
              icon: Icons.fact_check_outlined,
              title: 'No attendance data cached yet',
              subtitle:
                  'Pull down when online to download attendance for this month.',
            )
          else ...[
            _SessionSelector(
              sessions: sessions,
              selectedKey: selectedKey,
              onChanged: (next) => setState(() => _selectedSessionKey = next),
            ),
            const SizedBox(height: 14),
            if (selectedSession == null)
              const EmptySectionCard(
                icon: Icons.event_busy_outlined,
                title: 'No attendance sessions found',
                subtitle: 'Attendance sessions will appear here once scheduled.',
              )
            else ...[
              Row(
                children: [
                  Expanded(
                    child: _AttendanceSummaryCard(
                      label: 'Working days',
                      value: '${selectedSession.effectiveTotal}',
                      detail: selectedSession.session,
                      background: AppColors.burgundyGradient,
                      foreground: Colors.white,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _AttendanceSummaryCard(
                      label: 'Present',
                      value: '${selectedSession.attended}',
                      detail: selectedSession.effectiveTotal > 0
                          ? '${((selectedSession.attended / selectedSession.effectiveTotal) * 100).round()}%'
                          : '0%',
                      background: const LinearGradient(
                        colors: [Colors.white, Colors.white],
                      ),
                      foreground: AppColors.emerald,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              _AttendanceSummaryCard(
                label: 'Absent / not marked',
                value: '${selectedSession.notAttended}',
                detail: selectedSession.pending > 0
                    ? '${selectedSession.pending} pending'
                    : 'For ${selectedSession.session}',
                background: const LinearGradient(
                  colors: [Colors.white, Colors.white],
                ),
                foreground: AppColors.danger,
              ),
              const SizedBox(height: 16),
              if (selectedEntries.isEmpty)
                const EmptySectionCard(
                  icon: Icons.calendar_month_outlined,
                  title: 'No daily records for this session',
                  subtitle: 'Daily attendance will appear here after a class is scheduled.',
                )
              else
                ...selectedEntries.map(
                  (entry) => _DailySessionCard(entry: entry),
                ),
            ],
          ],
        ],
      ),
    );
  }
}

class _AttendanceEntry {
  final String date;
  final AttendanceDailySession session;

  const _AttendanceEntry(this.date, this.session);
}

class _SessionSelector extends StatelessWidget {
  final List<AttendanceSessionRow> sessions;
  final String selectedKey;
  final ValueChanged<String> onChanged;

  const _SessionSelector({
    required this.sessions,
    required this.selectedKey,
    required this.onChanged,
  });

  String _key(AttendanceSessionRow row) =>
      '${row.classType.toLowerCase()}::${row.session.trim().toLowerCase()}';

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 14, 12, 10),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Attendance',
                      style: TextStyle(
                        color: AppColors.textMuted,
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 1.2,
                      ),
                    ),
                    SizedBox(height: 4),
                    Text(
                      'Choose a session',
                      style: TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 19,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: AppColors.wineSoft,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Icon(Icons.fact_check_outlined, color: AppColors.wine),
              ),
            ],
          ),
          const SizedBox(height: 12),
          DropdownButtonHideUnderline(
            child: DropdownButton<String>(
              value: selectedKey.isEmpty ? null : selectedKey,
              isExpanded: true,
              borderRadius: BorderRadius.circular(18),
              hint: const Text('No sessions found'),
              icon: const Icon(Icons.keyboard_arrow_down_rounded, color: AppColors.wine),
              style: const TextStyle(
                color: AppColors.wineDeep,
                fontSize: 14,
                fontWeight: FontWeight.w800,
              ),
              items: sessions
                  .map(
                    (row) => DropdownMenuItem<String>(
                      value: _key(row),
                      child: Text(
                        row.session,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  )
                  .toList(),
              onChanged: sessions.isEmpty ? null : (value) {
                if (value != null) onChanged(value);
              },
            ),
          ),
        ],
      ),
    );
  }
}

class _AttendanceSummaryCard extends StatelessWidget {
  final String label;
  final String value;
  final String detail;
  final LinearGradient background;
  final Color foreground;

  const _AttendanceSummaryCard({
    required this.label,
    required this.value,
    required this.detail,
    required this.background,
    required this.foreground,
  });

  @override
  Widget build(BuildContext context) {
    final isFilled = foreground == Colors.white;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        gradient: background,
        borderRadius: BorderRadius.circular(24),
        border: isFilled ? null : Border.all(color: AppColors.border),
        boxShadow: [
          BoxShadow(
            color: isFilled ? const Color(0x28350A1A) : const Color(0x10350A1A),
            blurRadius: 10,
            offset: const Offset(0, 5),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(color: foreground.withValues(alpha: .78), fontSize: 11.5, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Text(value, style: TextStyle(color: foreground, fontSize: 28, fontWeight: FontWeight.w900)),
          const SizedBox(height: 3),
          Text(detail, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: foreground.withValues(alpha: .72), fontSize: 11, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

class _DailySessionCard extends StatelessWidget {
  final _AttendanceEntry entry;

  const _DailySessionCard({required this.entry});

  @override
  Widget build(BuildContext context) {
    final colors = _AttendanceTabState._statusColors(entry.session.status);
    return Container(
      margin: const EdgeInsets.only(bottom: 11),
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x10350A1A),
            blurRadius: 9,
            offset: Offset(0, 5),
          ),
        ],
      ),
      child: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
            decoration: const BoxDecoration(
              color: AppColors.wineSoft,
            ),
            child: Row(
              children: [
                const Text('Date', style: TextStyle(color: AppColors.wineDeep, fontSize: 11, fontWeight: FontWeight.w900, letterSpacing: .7)),
                const Spacer(),
                Flexible(
                  child: Text(entry.session.session, maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.right, style: const TextStyle(color: AppColors.wineDeep, fontSize: 11, fontWeight: FontWeight.w900, letterSpacing: .4)),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
            child: Row(
              children: [
                Text(_AttendanceTabState._dateLabel(entry.date), style: const TextStyle(color: AppColors.textPrimary, fontSize: 14, fontWeight: FontWeight.w900)),
                const Spacer(),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(color: colors.$1, borderRadius: BorderRadius.circular(999)),
                  child: Text(entry.session.statusLabel.toUpperCase(), style: TextStyle(color: colors.$2, fontSize: 11, fontWeight: FontWeight.w900)),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ScopeSelector extends StatelessWidget {
  final String selected;
  final ValueChanged<String> onSelect;

  const _ScopeSelector({required this.selected, required this.onSelect});

  @override
  Widget build(BuildContext context) {
    const options = [
      ('all', 'Overall'),
      ('hifz', 'Hifz'),
      ('school', 'School'),
    ];
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: options.map((opt) {
          final isSelected = selected == opt.$1;
          return Expanded(
            child: GestureDetector(
              onTap: () => onSelect(opt.$1),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 160),
                padding: const EdgeInsets.symmetric(vertical: 9),
                decoration: BoxDecoration(
                  color: isSelected ? AppColors.emeraldDark : Colors.transparent,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  opt.$2,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w800,
                    color: isSelected ? Colors.white : AppColors.textMuted,
                  ),
                ),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }
}

class _TodayAttendanceCard extends StatelessWidget {
  final String todayYmd;
  final String? monthStartYmd;
  final String? monthEndYmd;
  final AttendanceDailyDay? todayData;

  const _TodayAttendanceCard({
    required this.todayYmd,
    this.monthStartYmd,
    this.monthEndYmd,
    required this.todayData,
  });

  String _todayPrettyLabel() {
    final parsed = DateTime.tryParse(todayYmd);
    if (parsed == null) return todayYmd;
    return DateFormat('dd MMM yyyy • Eee').format(parsed);
  }

  static (Color bg, Color fg) _sessionColors(String status) {
    switch (status.toLowerCase()) {
      case 'present':
        return (const Color(0xFFE7F6F0), AppColors.emeraldDark);
      case 'late':
        return (const Color(0xFFFFF4DB), const Color(0xFF9A5B00));
      case 'absent':
      case 'outside':
        return (const Color(0xFFFFEBEE), const Color(0xFF9E1F28));
      case 'leave':
        return (const Color(0xFFECEFF4), const Color(0xFF475569));
      case 'cancelled':
        return (const Color(0xFFF3F4F6), const Color(0xFF6B7280));
      default:
        return (const Color(0xFFEFF6FF), const Color(0xFF1E5EB8));
    }
  }

  static (Color bg, Color fg, String text) _dayBadge(AttendanceDailyDay day) {
    if (day.effectiveTotal == 0 && day.cancelled > 0) {
      return (const Color(0xFFF1F5F9), const Color(0xFF475569), 'Cancelled');
    }
    if (day.notAttended == 0 && day.pending == 0 && day.effectiveTotal > 0) {
      return day.late > 0
          ? (
              const Color(0xFFFFF8E1),
              const Color(0xFF9A5B00),
              '${day.attended}/${day.effectiveTotal} (Late)'
            )
          : (
              AppColors.emeraldSoft,
              AppColors.emeraldDark,
              '${day.attended}/${day.effectiveTotal} Present'
            );
    }
    if (day.absent > 0) {
      return (
        const Color(0xFFFFEBEE),
        const Color(0xFF9E1F28),
        '${day.attended}/${day.effectiveTotal} • ${day.absent} Absent'
      );
    }
    if (day.leave > 0) {
      return (
        const Color(0xFFEEF2F6),
        const Color(0xFF475569),
        '${day.attended}/${day.effectiveTotal} • ${day.leave} Leave'
      );
    }
    return (
      const Color(0xFFEFF6FF),
      const Color(0xFF1E5EB8),
      '${day.attended}/${day.effectiveTotal} (${day.pending} Pending)'
    );
  }

  @override
  Widget build(BuildContext context) {
    final inCurrentMonth = (monthStartYmd == null || todayYmd.compareTo(monthStartYmd!) >= 0) &&
        (monthEndYmd == null || todayYmd.compareTo(monthEndYmd!) <= 0);
    final day = todayData;

    return SectionCard(
      title: 'Daily Attendance',
      trailing: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: AppColors.emeraldSoft,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(
          'Today • ${_todayPrettyLabel()}',
          style: const TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w800,
            color: AppColors.emeraldDark,
          ),
        ),
      ),
      child: !inCurrentMonth
          ? const Text(
              'Select the current month to view today\'s attendance.',
              style: TextStyle(fontSize: 12.5, color: AppColors.textMuted),
            )
          : (day == null || day.sessions.isEmpty)
              ? const Text(
                  'No classes recorded for today yet.',
                  style: TextStyle(fontSize: 12.5, color: AppColors.textMuted),
                )
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          'Today\'s Sessions (${day.sessions.length})',
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        const Spacer(),
                        Builder(
                          builder: (_) {
                            final b = _dayBadge(day);
                            return Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 9, vertical: 4),
                              decoration: BoxDecoration(
                                color: b.$1,
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                b.$3,
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w800,
                                  color: b.$2,
                                ),
                              ),
                            );
                          },
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: day.sessions.map((s) {
                        final c = _sessionColors(s.status);
                        return Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 10, vertical: 6),
                          decoration: BoxDecoration(
                            color: c.$1,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            '${s.session} • ${s.statusLabel}',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: c.$2,
                            ),
                          ),
                        );
                      }).toList(),
                    ),
                  ],
                ),
    );
  }
}

class _RangeSelectorPills extends StatelessWidget {
  final String selected;
  final ValueChanged<String> onSelect;

  const _RangeSelectorPills({required this.selected, required this.onSelect});

  @override
  Widget build(BuildContext context) {
    const items = [
      ('7d', 'Last 7 Days'),
      ('14d', 'Last 2 Weeks'),
      ('month', 'Monthly'),
    ];
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: items.map((item) {
        final active = selected == item.$1;
        return InkWell(
          onTap: () => onSelect(item.$1),
          borderRadius: BorderRadius.circular(999),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 160),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
            decoration: BoxDecoration(
              color: active ? const Color(0xFF2563EB) : Colors.white,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(
                color: active ? const Color(0xFF2563EB) : AppColors.border,
              ),
            ),
            child: Text(
              item.$2,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
                color: active ? Colors.white : AppColors.textPrimary,
              ),
            ),
          ),
        );
      }).toList(),
    );
  }
}

class _AttendanceStatisticsCard extends StatelessWidget {
  final AttendanceWindowStats stats;
  const _AttendanceStatisticsCard({required this.stats});

  @override
  Widget build(BuildContext context) {
    final pct = stats.percentage;
    final Color pctBg;
    final Color pctFg;
    if (stats.total == 0) {
      pctBg = const Color(0xFFFEE2E2);
      pctFg = const Color(0xFFB91C1C);
    } else if (pct >= 75) {
      pctBg = const Color(0xFFDCFCE7);
      pctFg = const Color(0xFF15803D);
    } else if (pct >= 50) {
      pctBg = const Color(0xFFFEF3C7);
      pctFg = const Color(0xFFB45309);
    } else {
      pctBg = const Color(0xFFFEE2E2);
      pctFg = const Color(0xFFB91C1C);
    }

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: const Color(0xFFEFF6FF),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Icon(
                  Icons.bar_chart_rounded,
                  color: Color(0xFF2563EB),
                  size: 22,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Attendance Statistics',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '${stats.startDate} to ${stats.endDate}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textMuted,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                ),
              ),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                decoration: BoxDecoration(
                  color: pctBg,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  '${pct.toStringAsFixed(1)}%',
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w800,
                    color: pctFg,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: _StatCircleCol(
                  icon: Icons.check_circle_outline_rounded,
                  iconColor: const Color(0xFF16A34A),
                  bgColor: const Color(0xFFDCFCE7),
                  label: 'Present',
                  count: stats.present,
                ),
              ),
              Expanded(
                child: _StatCircleCol(
                  icon: Icons.cancel_outlined,
                  iconColor: const Color(0xFFDC2626),
                  bgColor: const Color(0xFFFEE2E2),
                  label: 'Absent',
                  count: stats.absent,
                ),
              ),
              Expanded(
                child: _StatCircleCol(
                  icon: Icons.block_rounded,
                  iconColor: const Color(0xFFD97706),
                  bgColor: const Color(0xFFFEF3C7),
                  label: 'Cancelled',
                  count: stats.cancelled,
                ),
              ),
              Expanded(
                child: _StatCircleCol(
                  icon: Icons.calendar_today_outlined,
                  iconColor: const Color(0xFF475569),
                  bgColor: const Color(0xFFF1F5F9),
                  label: 'Total',
                  count: stats.total,
                ),
              ),
            ],
          ),
          if (stats.late > 0 || stats.pending > 0) ...[
            const SizedBox(height: 12),
            Text(
              [
                if (stats.late > 0) '${stats.late} late (included in Present)',
                if (stats.pending > 0) '${stats.pending} unmarked/pending',
              ].join(' • '),
              style: const TextStyle(
                fontSize: 11.5,
                color: AppColors.textMuted,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _StatCircleCol extends StatelessWidget {
  final IconData icon;
  final Color iconColor;
  final Color bgColor;
  final String label;
  final int count;

  const _StatCircleCol({
    required this.icon,
    required this.iconColor,
    required this.bgColor,
    required this.label,
    required this.count,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Container(
          width: 38,
          height: 38,
          decoration: BoxDecoration(
            color: bgColor,
            shape: BoxShape.circle,
          ),
          child: Icon(icon, size: 20, color: iconColor),
        ),
        const SizedBox(height: 6),
        Text(
          label,
          style: const TextStyle(
            fontSize: 11.5,
            color: AppColors.textMuted,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          '$count',
          style: const TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w800,
            color: AppColors.textPrimary,
          ),
        ),
      ],
    );
  }
}

class _DailyOverviewStripCard extends StatelessWidget {
  final String title;
  final List<AttendanceWindowSlot> slots;
  final String? selectedDate;
  final ValueChanged<String> onSelectDate;

  const _DailyOverviewStripCard({
    required this.title,
    required this.slots,
    required this.selectedDate,
    required this.onSelectDate,
  });

  static (IconData icon, Color fg, Color bg, String sub) _slotVisual(
      AttendanceDailyDay? day) {
    if (day == null || (day.effectiveTotal == 0 && day.cancelled == 0)) {
      return (
        Icons.calendar_today_outlined,
        const Color(0xFF64748B),
        const Color(0xFFF1F5F9),
        'No data',
      );
    }
    if (day.effectiveTotal == 0 && day.cancelled > 0) {
      return (
        Icons.block_rounded,
        const Color(0xFFD97706),
        const Color(0xFFFEF3C7),
        'Off',
      );
    }
    if (day.notAttended == 0 && day.pending == 0) {
      return day.late > 0
          ? (
              Icons.access_time_rounded,
              const Color(0xFFB45309),
              const Color(0xFFFEF3C7),
              '${day.attended}/${day.effectiveTotal} Late',
            )
          : (
              Icons.check_circle_outline_rounded,
              const Color(0xFF16A34A),
              const Color(0xFFDCFCE7),
              '${day.attended}/${day.effectiveTotal}',
            );
    }
    if (day.absent > 0 || day.leave > 0) {
      return (
        Icons.cancel_outlined,
        const Color(0xFFDC2626),
        const Color(0xFFFEE2E2),
        '${day.attended}/${day.effectiveTotal}',
      );
    }
    return (
      Icons.hourglass_empty_rounded,
      const Color(0xFF2563EB),
      const Color(0xFFEFF6FF),
      '${day.attended}/${day.effectiveTotal}',
    );
  }

  @override
  Widget build(BuildContext context) {
    AttendanceWindowSlot? selectedSlot;
    if (selectedDate != null) {
      for (final s in slots) {
        if (s.date == selectedDate) {
          selectedSlot = s;
          break;
        }
      }
    }

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: AppColors.textPrimary,
            ),
          ),
          const SizedBox(height: 12),
          if (slots.isEmpty)
            const Text(
              'No attendance dates in this period.',
              style: TextStyle(fontSize: 12.5, color: AppColors.textMuted),
            )
          else
            SizedBox(
              height: 112,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: slots.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (context, index) {
                  final slot = slots[index];
                  final vis = _slotVisual(slot.dayData);
                  final isSelected = selectedDate == slot.date;
                  return InkWell(
                    onTap: () => onSelectDate(slot.date),
                    borderRadius: BorderRadius.circular(14),
                    child: Container(
                      width: 72,
                      padding: const EdgeInsets.symmetric(
                          horizontal: 6, vertical: 10),
                      decoration: BoxDecoration(
                        color: isSelected
                            ? const Color(0xFFF0FDF4)
                            : const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: isSelected
                              ? AppColors.emerald
                              : AppColors.border,
                          width: isSelected ? 1.5 : 1,
                        ),
                      ),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            slot.weekdayShort,
                            style: const TextStyle(
                              fontSize: 11.5,
                              color: AppColors.textMuted,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          Container(
                            width: 30,
                            height: 30,
                            decoration: BoxDecoration(
                              color: vis.$3,
                              shape: BoxShape.circle,
                            ),
                            child: Icon(vis.$1, size: 17, color: vis.$2),
                          ),
                          Text(
                            slot.dayNumber,
                            style: const TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                              color: AppColors.textPrimary,
                            ),
                          ),
                          Text(
                            vis.$4,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w600,
                              color: slot.dayData == null
                                  ? AppColors.textMuted
                                  : vis.$2,
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
          if (selectedSlot != null) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: AppColors.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    selectedSlot.dayData?.formattedDate ?? selectedSlot.date,
                    style: const TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w800,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 6),
                  if (selectedSlot.dayData == null ||
                      selectedSlot.dayData!.sessions.isEmpty)
                    const Text(
                      'No classes scheduled on this day.',
                      style:
                          TextStyle(fontSize: 12, color: AppColors.textMuted),
                    )
                  else
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: selectedSlot.dayData!.sessions.map((s) {
                        final colors =
                            _TodayAttendanceCard._sessionColors(s.status);
                        return Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 8, vertical: 4),
                          decoration: BoxDecoration(
                            color: colors.$1,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            '${s.session} • ${s.statusLabel}',
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: colors.$2,
                            ),
                          ),
                        );
                      }).toList(),
                    ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}
