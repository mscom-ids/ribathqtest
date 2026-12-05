import 'package:flutter/material.dart';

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
  String _scope = 'all'; // 'all' | 'hifz' | 'school'
  bool _showAllDays = false;

  AttendanceSectionData? _resolveActive(AttendanceSectionData root) {
    if (_scope == 'hifz') return root.hifzAttendance ?? root;
    if (_scope == 'school') return root.schoolAttendance;
    return root;
  }

  @override
  Widget build(BuildContext context) {
    final rootAtt = widget.repository.attendanceData;
    final active = rootAtt == null ? null : _resolveActive(rootAtt);

    return RefreshIndicator(
      onRefresh: widget.repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          if (rootAtt == null)
            const EmptySectionCard(
              icon: Icons.fact_check_outlined,
              title: 'No attendance data cached yet',
              subtitle:
                  'Pull down when online to download attendance for this month.',
            )
          else ...[
            _ScopeSelector(
              selected: _scope,
              onSelect: (next) => setState(() {
                _scope = next;
                _showAllDays = false;
              }),
            ),
            const SizedBox(height: 12),
            if (_scope == 'school' && (active == null || !active.hasAnyActivity))
              const EmptySectionCard(
                icon: Icons.school_outlined,
                title: 'School attendance not started yet',
                subtitle:
                    'Once school attendance schedules and entries are started on the portal, monthly and daily school attendance will appear here automatically.',
              )
            else if (active != null) ...[
              SectionCard(
                title: _scope == 'school'
                    ? 'School Monthly Attendance Summary'
                    : (_scope == 'hifz'
                        ? 'Hifz Monthly Attendance Summary'
                        : 'Monthly Attendance Summary'),
                trailing: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(
                    color: AppColors.emeraldSoft,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    '${active.percentage.toStringAsFixed(1)}%',
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      color: AppColors.emeraldDark,
                    ),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(8),
                      child: LinearProgressIndicator(
                        value: (active.percentage / 100).clamp(0.0, 1.0),
                        minHeight: 10,
                        backgroundColor: AppColors.surface,
                        color: AppColors.emerald,
                      ),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      'Attended ${active.attendedClasses} / ${active.effectiveClasses} classes'
                      '${active.cancelledClasses > 0 ? ' (${active.cancelledClasses} cancelled)' : ''}',
                      style: const TextStyle(
                        fontSize: 12.5,
                        color: AppColors.textMuted,
                      ),
                    ),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        _PillStat(
                            'Attended', active.attendedClasses, AppColors.emerald),
                        _PillStat('Not Attended', active.notAttendedClasses,
                            const Color(0xFFB3261E)),
                        _PillStat('Late', active.lateClasses, AppColors.gold),
                        if (active.pendingClasses > 0)
                          _PillStat('Pending', active.pendingClasses,
                              const Color(0xFF1E6FB8)),
                        if (active.leaveClasses > 0)
                          _PillStat('Leave', active.leaveClasses,
                              const Color(0xFF5D706A)),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
              _DailyAttendanceCard(
                days: active.daily,
                showAll: _showAllDays,
                onToggleShowAll: () =>
                    setState(() => _showAllDays = !_showAllDays),
              ),
              const SizedBox(height: 14),
              SectionCard(
                title: 'Class & Session Breakdown',
                child: active.sessions.isEmpty
                    ? const Text(
                        'No session-level records for this month.',
                        style: TextStyle(color: AppColors.textMuted),
                      )
                    : Column(
                        children: active.sessions.map((row) {
                          final pct = row.effectiveTotal > 0
                              ? ((row.attended / row.effectiveTotal) * 100)
                                  .toStringAsFixed(0)
                              : '0';
                          return Container(
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: AppColors.surface,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: AppColors.border),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        row.session,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w800,
                                          color: AppColors.textPrimary,
                                        ),
                                      ),
                                    ),
                                    Text(
                                      '${row.attended}/${row.effectiveTotal} ($pct%)',
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                        color: AppColors.emeraldDark,
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  'Attended: ${row.attended}  •  Not attended: ${row.notAttended}  •  Late: ${row.late}'
                                  '${row.pending > 0 ? '  •  Pending: ${row.pending}' : ''}',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textMuted,
                                  ),
                                ),
                              ],
                            ),
                          );
                        }).toList(),
                      ),
              ),
            ],
          ],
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

class _DailyAttendanceCard extends StatelessWidget {
  final List<AttendanceDailyDay> days;
  final bool showAll;
  final VoidCallback onToggleShowAll;

  const _DailyAttendanceCard({
    required this.days,
    required this.showAll,
    required this.onToggleShowAll,
  });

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

  @override
  Widget build(BuildContext context) {
    final visibleDays =
        (!showAll && days.length > 7) ? days.take(7).toList() : days;
    return SectionCard(
      title: 'Daily Attendance',
      trailing: days.isEmpty
          ? null
          : Text(
              '${days.length} ${days.length == 1 ? 'day' : 'days'}',
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w700,
                color: AppColors.textMuted,
              ),
            ),
      child: days.isEmpty
          ? const Text(
              'No daily class attendance records yet for this month.',
              style: TextStyle(color: AppColors.textMuted),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ...visibleDays.map((day) {
                  final badge = _dayBadge(day);
                  return Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                day.formattedDate,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w800,
                                  fontSize: 13.5,
                                  color: AppColors.textPrimary,
                                ),
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 9, vertical: 4),
                              decoration: BoxDecoration(
                                color: badge.$1,
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                badge.$3,
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w800,
                                  color: badge.$2,
                                ),
                              ),
                            ),
                          ],
                        ),
                        if (day.sessions.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: day.sessions.map((s) {
                              final colors = _sessionColors(s.status);
                              return Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 9, vertical: 5),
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
                      ],
                    ),
                  );
                }),
                if (days.length > 7)
                  TextButton.icon(
                    onPressed: onToggleShowAll,
                    icon: Icon(
                      showAll
                          ? Icons.keyboard_arrow_up_rounded
                          : Icons.keyboard_arrow_down_rounded,
                      size: 18,
                    ),
                    label: Text(
                      showAll
                          ? 'Show recent 7 days'
                          : 'Show all ${days.length} days',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
              ],
            ),
    );
  }
}

class _PillStat extends StatelessWidget {
  final String label;
  final int count;
  final Color color;

  const _PillStat(this.label, this.count, this.color);

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(
        '$label: $count',
        style: TextStyle(
          color: color,
          fontWeight: FontWeight.w700,
          fontSize: 12,
        ),
      ),
    );
  }
}
