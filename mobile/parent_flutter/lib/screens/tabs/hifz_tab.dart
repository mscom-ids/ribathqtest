import 'package:flutter/material.dart';

import '../../services/parent_repository.dart';
import '../../widgets/status_widgets.dart';

class HifzTab extends StatelessWidget {
  final ParentRepository repository;
  const HifzTab({super.key, required this.repository});

  @override
  Widget build(BuildContext context) {
    final hifz = repository.hifzData;
    return RefreshIndicator(
      onRefresh: repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          if (hifz == null)
            const EmptySectionCard(
              icon: Icons.auto_stories_outlined,
              title: 'No Hifz report cached yet',
              subtitle:
                  'Pull down when online to load daily memorization and muraja\'a logs.',
            )
          else ...[
            GridView.count(
              crossAxisCount: 2,
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 1.45,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              children: [
                MetricTile(
                  label: 'New Memorization',
                  value: '${hifz.newPages.toStringAsFixed(1)} pg',
                  subtitle: hifz.completedJuz != null
                      ? 'Completed Juz: ${hifz.completedJuz}'
                      : null,
                  icon: Icons.menu_book_rounded,
                  accent: AppColors.emerald,
                ),
                MetricTile(
                  label: 'Recent Revision',
                  value: '${hifz.recentPages.toStringAsFixed(1)} pg',
                  subtitle: '${hifz.recentDays} active days',
                  icon: Icons.repeat_rounded,
                  accent: const Color(0xFF1E6FB8),
                ),
                MetricTile(
                  label: 'Juz Revision',
                  value: '${hifz.juzRevision.toStringAsFixed(1)} pg',
                  subtitle:
                      'New Rev: ${hifz.newRevision.toStringAsFixed(1)} • Old: ${hifz.oldRevision.toStringAsFixed(1)}',
                  icon: Icons.layers_outlined,
                  accent: AppColors.gold,
                ),
                MetricTile(
                  label: 'Total Recited',
                  value: '${hifz.totalRecited.toStringAsFixed(1)} pg',
                  subtitle: 'Month ${hifz.month}',
                  icon: Icons.check_circle_outline_rounded,
                  accent: AppColors.emeraldDark,
                ),
              ],
            ),
            const SizedBox(height: 14),
            SectionCard(
              title: 'Weekly Breakdown',
              child: hifz.weekly.isEmpty
                  ? const Text(
                      'No weekly logs recorded in this period.',
                      style: TextStyle(color: AppColors.textMuted),
                    )
                  : Column(
                      children: hifz.weekly.map((w) {
                        final label =
                            (w['week_label'] ?? w['week'] ?? 'Week').toString();
                        final newPg = w['new_pages'] ?? 0;
                        final recentPg = w['recent_pages'] ?? 0;
                        final juzRev = w['juz_revision'] ?? 0;
                        return ListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          leading: const Icon(Icons.calendar_view_week_rounded,
                              color: AppColors.emerald),
                          title: Text(
                            label,
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          subtitle: Text(
                            'New: $newPg  •  Recent: $recentPg  •  Juz Rev: $juzRev',
                            style: const TextStyle(fontSize: 12),
                          ),
                        );
                      }).toList(),
                    ),
            ),
            if (hifz.pastReports.isNotEmpty) ...[
              const SizedBox(height: 14),
              SectionCard(
                title: 'Recent Monthly History',
                child: Column(
                  children: hifz.pastReports.take(6).map((r) {
                    final m = (r['month'] ?? r['report_month'] ?? '').toString();
                    final grade = (r['grade'] ?? '-').toString();
                    final totalPts = r['total_points'] ?? '-';
                    return ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        m,
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      trailing: Text(
                        'Grade: $grade • $totalPts pts',
                        style: const TextStyle(
                          fontWeight: FontWeight.w600,
                          color: AppColors.emeraldDark,
                        ),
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
