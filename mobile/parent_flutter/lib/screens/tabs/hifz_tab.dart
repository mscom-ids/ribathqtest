import 'package:flutter/material.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../models/parent_models.dart';
import '../../services/parent_repository.dart';
import '../../utils/hifz_formatter.dart';
import '../../widgets/status_widgets.dart';

class HifzTab extends StatefulWidget {
  final ParentRepository repository;
  const HifzTab({super.key, required this.repository});

  @override
  State<HifzTab> createState() => _HifzTabState();
}

class _HifzTabState extends State<HifzTab> {
  bool _showYearSummary = false;

  String _formatMonthTitle(String raw) {
    final trimmed = raw.trim();
    if (trimmed.length >= 7) {
      final parsed = DateTime.tryParse('${trimmed.substring(0, 7)}-01');
      if (parsed != null) return DateFormat('MMM yyyy').format(parsed);
    }
    return trimmed.isEmpty ? '-' : trimmed;
  }

  String _fmtNum(num v) =>
      v == v.roundToDouble() ? v.toInt().toString() : v.toStringAsFixed(2);

  @override
  Widget build(BuildContext context) {
    final hifz = widget.repository.hifzData;
    final assessment = widget.repository.assessmentData;

    final isHafiz = assessment?.isHafiz ??
        hifz?.isHafiz ??
        widget.repository.activeChild?.isHafiz ??
        false;
    final completedJuz = isHafiz
        ? 30
        : (hifz?.completedJuz ?? widget.repository.activeChild?.completedJuz);

    return RefreshIndicator(
      onRefresh: widget.repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 100),
        children: [
          if (hifz == null)
            const EmptySectionCard(
              icon: Icons.auto_stories_outlined,
              title: 'No Hifz report cached yet',
              subtitle:
                  'Pull down when online to load daily memorization and revision logs.',
            )
          else ...[
            // Top Month / Year Summary toggle + Hafiz badge (mirrors webapp)
            Row(
              children: [
                Expanded(
                  child: SegmentedButton<bool>(
                    segments: const [
                      ButtonSegment<bool>(
                        value: false,
                        label: Text('Month'),
                      ),
                      ButtonSegment<bool>(
                        value: true,
                        label: Text('Year Summary'),
                      ),
                    ],
                    selected: {_showYearSummary},
                    onSelectionChanged: (sel) =>
                        setState(() => _showYearSummary = sel.first),
                  ),
                ),
                if (isHafiz) ...[
                  const SizedBox(width: 10),
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    decoration: BoxDecoration(
                      gradient: AppColors.burgundyGradient,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: const Text(
                      '✦ Hafiz',
                      style: TextStyle(
                        color: Color(0xFFFDE69B),
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 12),

            if (_showYearSummary)
              _YearSummaryCard(
                reports: hifz.pastReports,
                isHafiz: isHafiz,
                formatMonthTitle: _formatMonthTitle,
              )
            else ...[
              // 4 Pastel KPI Cards matching Webapp
              GridView(
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 2,
                  mainAxisSpacing: 8,
                  crossAxisSpacing: 8,
                  mainAxisExtent: 98,
                ),
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                children: isHafiz
                    ? [
                        _PastelStatCard(
                          label: 'New revision',
                          value: '${_fmtNum(hifz.newRevision)} juz',
                          tone: _Tone.blue,
                          gradient: AppColors.heroGradient,
                          filled: true,
                        ),
                        _PastelStatCard(
                          label: 'Old revision',
                          value: '${_fmtNum(hifz.oldRevision)} juz',
                          tone: _Tone.orange,
                        ),
                        _PastelStatCard(
                          label: 'Revision days',
                          value: '${hifz.hafizRevisionDays}',
                          detail: '${_fmtNum(hifz.totalHafizRevised)} juz revised',
                          tone: _Tone.emerald,
                        ),
                        _PastelStatCard(
                          label: 'Juz completed',
                          value: '${completedJuz ?? 30} / 30',
                          tone: _Tone.violet,
                        ),
                      ]
                    : [
                        _PastelStatCard(
                          label: 'New Hifz pages',
                          value: _fmtNum(hifz.newPages),
                          tone: _Tone.blue,
                          gradient: AppColors.heroGradient,
                          filled: true,
                        ),
                        _PastelStatCard(
                          label: 'Recent revision',
                          value: '${_fmtNum(hifz.recentPages)} pg',
                          detail: '${hifz.recentDays} days',
                          tone: _Tone.orange,
                        ),
                        _PastelStatCard(
                          label: 'Juz revised',
                          value: _fmtNum(hifz.juzRevision),
                          detail: 'juz',
                          tone: _Tone.emerald,
                        ),
                        _PastelStatCard(
                          label: 'Juz completed',
                          value: '${completedJuz ?? 0} / 30',
                          tone: _Tone.violet,
                        ),
                      ],
              ),
              const SizedBox(height: 10),

              // Monthly Grade Strip matching Webapp
              Container(
                width: double.infinity,
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.border),
                ),
                child: Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    const Text(
                      'Monthly Grade',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: AppColors.wineDeep,
                      ),
                    ),
                    Builder(
                      builder: (_) {
                        if (assessment == null) {
                          return const Text(
                            '—',
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                              color: AppColors.textMuted,
                            ),
                          );
                        }
                        if (!assessment.gradeVisible) {
                          return const Text(
                            'Pending',
                            style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w800,
                              color: AppColors.textMuted,
                            ),
                          );
                        }
                        final gText = assessment.grade ?? '-';
                        final gStyle = GradeVisualStyle.resolve(gText);
                        return Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: gStyle.bg,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(
                              color: gStyle.border.withValues(alpha: 0.7),
                            ),
                          ),
                          child: Text(
                            gText,
                            style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w800,
                              color: gStyle.fg,
                            ),
                          ),
                        );
                      },
                    ),
                    if (assessment != null && !assessment.gradeVisible)
                      Text(
                        'Available ${assessment.gradeAvailableOn ?? 'month-end'}',
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textMuted,
                        ),
                      )
                    else if (assessment?.totalPoints != null)
                      Text(
                        '${_fmtNum(assessment!.totalPoints!)} pts'
                        '${assessment.bonusPoints != null && assessment.bonusPoints! > 0 ? ' • +${_fmtNum(assessment.bonusPoints!)} bonus' : ''}',
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textMuted,
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              const Text(
                'WEEKLY HIFZ REPORT — MONTHLY BREAKDOWN BY WEEK',
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.4,
                  color: AppColors.textMuted,
                ),
              ),
              const SizedBox(height: 8),

              if (hifz.weekly.isEmpty)
                const EmptySectionCard(
                  icon: Icons.calendar_view_week_outlined,
                  title: 'No hifz report data',
                  subtitle: 'No logs recorded for the selected period.',
                )
              else
                ...hifz.weekly.map(
                  (week) => Padding(
                    padding: const EdgeInsets.only(bottom: 14),
                    child: _WeeklyHifzTableCard(
                      week: week,
                      isHafiz: isHafiz,
                      fmtNum: _fmtNum,
                    ),
                  ),
                ),
            ],
          ],
        ],
      ),
    );
  }
}

enum _Tone { blue, orange, emerald, violet }

extension on _Tone {
  Color get bg => switch (this) {
        _Tone.blue => const Color(0xFFEFF6FF),
        _Tone.orange => const Color(0xFFEEF2FF),
        _Tone.emerald => const Color(0xFFECFDF5),
        _Tone.violet => const Color(0xFFF0F9FF),
      };

  Color get border => switch (this) {
        _Tone.blue => const Color(0xFFBFDBFE),
        _Tone.orange => const Color(0xFFC7D2FE),
        _Tone.emerald => const Color(0xFFA7F3D0),
        _Tone.violet => const Color(0xFFBAE6FD),
      };

  Color get fg => switch (this) {
        _Tone.blue => AppColors.wine,
        _Tone.orange => const Color(0xFF4338CA),
        _Tone.emerald => const Color(0xFF047857),
        _Tone.violet => const Color(0xFF0369A1),
      };
}

class _PastelStatCard extends StatelessWidget {
  final String label;
  final String value;
  final String? detail;
  final _Tone tone;
  final LinearGradient? gradient;
  final bool filled;

  const _PastelStatCard({
    required this.label,
    required this.value,
    this.detail,
    required this.tone,
    this.gradient,
    this.filled = false,
  });

  @override
  Widget build(BuildContext context) {
    final primaryFg = filled ? Colors.white : AppColors.wineDeep;
    final subFg = filled ? const Color(0xFFDBEAFE) : AppColors.textMuted;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: gradient == null ? Colors.white : null,
        gradient: gradient,
        borderRadius: BorderRadius.circular(16),
        border: filled ? null : Border.all(color: AppColors.border),
        boxShadow: filled
            ? const [
                BoxShadow(
                  color: Color(0x281E3A8A),
                  blurRadius: 10,
                  offset: Offset(0, 4),
                ),
              ]
            : null,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
              color: subFg,
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: 4),
          Text(
            value,
            style: TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w800,
              color: primaryFg,
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          if (detail != null) ...[
            const SizedBox(height: 2),
            Text(
              detail!,
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: subFg.withValues(alpha: 0.9),
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ],
      ),
    );
  }
}

class _WeeklyHifzTableCard extends StatelessWidget {
  final HifzWeekEntry week;
  final bool isHafiz;
  final String Function(num) fmtNum;

  const _WeeklyHifzTableCard({
    required this.week,
    required this.isHafiz,
    required this.fmtNum,
  });

  @override
  Widget build(BuildContext context) {
    final columns = isHafiz
        ? [
            _ColDef(
              arabic: 'مراجعة جديدة',
              label: 'New Rev',
              tone: _Tone.blue,
              entries: (d) => d.newRevision,
              summaryText: '${fmtNum(week.newRevision)} juz',
            ),
            _ColDef(
              arabic: 'مراجعة قديمة',
              label: 'Old Rev',
              tone: _Tone.orange,
              entries: (d) => d.oldRevision,
              summaryText: '${fmtNum(week.oldRevision)} juz',
            ),
          ]
        : [
            _ColDef(
              arabic: 'حفظ يومي',
              label: 'New Hifz',
              tone: _Tone.blue,
              entries: (d) => d.newVerses,
              summaryText: '${fmtNum(week.newPages)} pages',
            ),
            _ColDef(
              arabic: 'تسميع',
              label: 'Revision',
              tone: _Tone.orange,
              entries: (d) => d.recentRevision,
              summaryText: week.recentPages > 0
                  ? '${fmtNum(week.recentPages)} pages'
                  : '${week.recentDays} days',
            ),
            _ColDef(
              arabic: 'مراجعة',
              label: 'Juz Rev',
              tone: _Tone.emerald,
              entries: (d) => d.juzRevision,
              summaryText: '${fmtNum(week.juzRevision)} Juz',
            ),
          ];

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: const BoxDecoration(
              color: AppColors.wineSoft,
              border: Border(
                bottom: BorderSide(color: AppColors.border),
              ),
            ),
            child: Text(
              'Week ${week.week}',
              style: const TextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w800,
                color: AppColors.wineDeep,
              ),
            ),
          ),

          // Column Header Row
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: const BoxDecoration(
              color: AppColors.winePale,
              border: Border(
                bottom: BorderSide(color: AppColors.border),
              ),
            ),
            child: Row(
              children: [
                const SizedBox(
                  width: 62,
                  child: Text(
                    'Date',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF475569),
                    ),
                  ),
                ),
                ...columns.map(
                  (c) => Expanded(
                    child: Column(
                      children: [
                        Text(
                          c.arabic,
                          textDirection: TextDirection.rtl,
                          style: const TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF334155),
                          ),
                          textAlign: TextAlign.center,
                        ),
                        Text(
                          '(${c.label})',
                          style: const TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w600,
                            color: Color(0xFF64748B),
                          ),
                          textAlign: TextAlign.center,
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),

          // Daily Rows
          ...week.days.map((day) {
            final hasEntries = columns.any((c) => c.entries(day).isNotEmpty);
            final isFriday = day.day.toLowerCase().startsWith('fri');
            final rowColor = hasEntries
                ? const Color(0xFFF1F5F9)
                : (isFriday ? const Color(0xFFFFFBEB) : Colors.white);

            final dayNum = day.date.length >= 10
                ? int.tryParse(day.date.substring(8, 10))?.toString() ??
                    day.date.substring(8, 10)
                : day.date;

            return Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: rowColor,
                border: const Border(
                  bottom: BorderSide(color: Color(0xFFF1F5F9)),
                ),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  SizedBox(
                    width: 62,
                    child: InkWell(
                      onTap: day.recordedBy.isEmpty
                          ? null
                          : () => showDialog<void>(
                                context: context,
                                builder: (ctx) => AlertDialog(
                                  title: Text('Recorded on ${day.date}'),
                                  content: Text(
                                    'Recorded by: ${day.recordedBy.join(', ')}',
                                  ),
                                  actions: [
                                    TextButton(
                                      onPressed: () => Navigator.of(ctx).pop(),
                                      child: const Text('Close'),
                                    ),
                                  ],
                                ),
                              ),
                      child: Row(
                        children: [
                          Text(
                            dayNum,
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 12,
                              color: Color(0xFF0F172A),
                            ),
                          ),
                          const SizedBox(width: 3),
                          Text(
                            day.day,
                            style: const TextStyle(
                              fontSize: 11,
                              color: Color(0xFF64748B),
                            ),
                          ),
                          if (day.recordedBy.isNotEmpty) ...[
                            const SizedBox(width: 3),
                            Container(
                              width: 5,
                              height: 5,
                              decoration: const BoxDecoration(
                                color: AppColors.wine,
                                shape: BoxShape.circle,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                  ...columns.map((c) {
                    final items = c.entries(day);
                    if (items.isEmpty) {
                      return const Expanded(
                        child: Center(
                          child: Text(
                            '—',
                            style: TextStyle(
                              fontSize: 12,
                              color: Color(0xFF94A3B8),
                            ),
                          ),
                        ),
                      );
                    }
                    final visible = items.take(3).toList();
                    final extra = items.length - visible.length;
                    return Expanded(
                      child: Wrap(
                        alignment: WrapAlignment.center,
                        spacing: 4,
                        runSpacing: 4,
                        children: [
                          ...visible.map(
                            (entry) => Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 7,
                                vertical: 3,
                              ),
                              decoration: BoxDecoration(
                                color: c.tone.bg,
                                borderRadius: BorderRadius.circular(7),
                                border: Border.all(color: c.tone.border),
                              ),
                              child: Text(
                                formatWeeklyHifzEntry(entry),
                                textDirection: TextDirection.rtl,
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w700,
                                  color: c.tone.fg,
                                ),
                              ),
                            ),
                          ),
                          if (extra > 0)
                            InkWell(
                              onTap: () => showDialog<void>(
                                context: context,
                                builder: (ctx) => AlertDialog(
                                  title: Text('${c.label} • ${day.date}'),
                                  content: Wrap(
                                    spacing: 6,
                                    runSpacing: 6,
                                    children: items
                                        .map(
                                          (e) => Chip(
                                            label: Text(
                                              formatWeeklyHifzEntry(e),
                                              textDirection: TextDirection.rtl,
                                            ),
                                          ),
                                        )
                                        .toList(),
                                  ),
                                  actions: [
                                    TextButton(
                                      onPressed: () => Navigator.of(ctx).pop(),
                                      child: const Text('Close'),
                                    ),
                                  ],
                                ),
                              ),
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(
                                      color: const Color(0xFFCBD5E1)),
                                ),
                                child: Text(
                                  '+$extra',
                                  style: const TextStyle(
                                    fontSize: 10.5,
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF334155),
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    );
                  }),
                ],
              ),
            );
          }),

          // Summary Footer Row
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
            color: const Color(0xFFFAF0F2),
            child: Row(
              children: [
                const SizedBox(
                  width: 62,
                  child: Text(
                    'Summary',
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.textMuted,
                    ),
                  ),
                ),
                ...columns.map(
                  (c) => Expanded(
                    child: Center(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 7, vertical: 3),
                        decoration: BoxDecoration(
                          color: c.tone.bg,
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          c.summaryText,
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                            color: c.tone.fg,
                          ),
                          textAlign: TextAlign.center,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ColDef {
  final String arabic;
  final String label;
  final _Tone tone;
  final List<String> Function(HifzDayEntry) entries;
  final String summaryText;

  _ColDef({
    required this.arabic,
    required this.label,
    required this.tone,
    required this.entries,
    required this.summaryText,
  });
}

class _YearSummaryCard extends StatelessWidget {
  final List<Map<String, dynamic>> reports;
  final bool isHafiz;
  final String Function(String) formatMonthTitle;

  const _YearSummaryCard({
    required this.reports,
    required this.isHafiz,
    required this.formatMonthTitle,
  });

  @override
  Widget build(BuildContext context) {
    return SectionCard(
      title: 'Year Summary',
      child: reports.isEmpty
          ? const Text(
              'No historical monthly report data available yet.',
              style: TextStyle(color: AppColors.textMuted),
            )
          : Column(
              children: reports.take(12).map((r) {
                final month = formatMonthTitle(
                    (r['report_month'] ?? r['month'] ?? '').toString());
                final grade = (r['grade'] ?? '-').toString();
                final att = r['attendance'] ?? '-';
                final details = isHafiz
                    ? 'New Rev: ${r['juz_revision'] ?? 0} juz • Old Rev: ${r['recent_pages'] ?? 0} juz'
                    : 'New: ${r['hifz_pages'] ?? 0} pg • Recent: ${r['recent_pages'] ?? 0} pg • Juz: ${r['juz_revision'] ?? 0}';
                return ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    month,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  subtitle: Text(
                    details,
                    style: const TextStyle(fontSize: 12),
                  ),
                  trailing: Text(
                    'Att: $att • $grade',
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      color: AppColors.wineDeep,
                    ),
                  ),
                );
              }).toList(),
            ),
    );
  }
}
