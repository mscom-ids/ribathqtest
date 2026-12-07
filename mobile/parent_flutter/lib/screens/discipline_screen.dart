import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../models/parent_models.dart';
import '../services/parent_repository.dart';
import '../widgets/status_widgets.dart';

class DisciplineScreen extends StatefulWidget {
  final ParentRepository repository;

  const DisciplineScreen({super.key, required this.repository});

  @override
  State<DisciplineScreen> createState() => _DisciplineScreenState();
}

class _DisciplineScreenState extends State<DisciplineScreen> {
  String? _acknowledgingId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      widget.repository.fetchDiscipline();
    });
  }

  static String _fmtDateTime(String? raw) {
    if (raw == null || raw.trim().isEmpty) return '—';
    final dt = DateTime.tryParse(raw.trim());
    if (dt == null) return raw;
    final ist = dt.toUtc().add(const Duration(hours: 5, minutes: 30));
    return DateFormat('dd MMM yyyy, hh:mm a').format(ist);
  }

  static String _fmtDate(String? raw) {
    if (raw == null || raw.trim().isEmpty) return '—';
    final dt = DateTime.tryParse(raw.trim());
    if (dt == null) return raw;
    return DateFormat('dd MMM yyyy').format(dt.toLocal());
  }

  Future<void> _acknowledgeNotice(DisciplineIncidentItem item) async {
    final noteCtrl = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Acknowledge Notice'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Confirm you have reviewed ${item.referenceNo} (${item.offenceName}).',
              style: const TextStyle(fontSize: 13.5),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: noteCtrl,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'Parent note / response (optional)',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.wineDeep,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Confirm'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _acknowledgingId = item.id);
    try {
      await widget.repository.acknowledgeDisciplineNotice(
        item.id,
        note: noteCtrl.text,
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Disciplinary notice acknowledged')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    } finally {
      noteCtrl.dispose();
      if (mounted) {
        setState(() => _acknowledgingId = null);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.repository,
      builder: (context, _) {
        final repo = widget.repository;
        final data = repo.disciplineData ??
            DisciplineSectionData(
              summary:
                  repo.homeData?.disciplineSummary ?? const DisciplineSummary(),
            );
        final summary = data.summary;
        final child = repo.activeChild;

        return Scaffold(
          backgroundColor: AppColors.surface,
          appBar: AppBar(
            backgroundColor: Colors.white,
            surfaceTintColor: Colors.white,
            foregroundColor: AppColors.wineDeep,
            elevation: 0,
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Disciplinary Notices',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 17,
                    color: AppColors.wineDeep,
                  ),
                ),
                if (child != null)
                  Text(
                    '${child.name} (${child.admNo})',
                    style: const TextStyle(
                      fontSize: 11.5,
                      color: AppColors.textMuted,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
              ],
            ),
            actions: [
              IconButton(
                onPressed: repo.isLoadingDiscipline
                    ? null
                    : () => repo.fetchDiscipline(force: true),
                icon: repo.isLoadingDiscipline
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: AppColors.wine,
                        ),
                      )
                    : const Icon(Icons.refresh_rounded),
                tooltip: 'Refresh notices',
              ),
            ],
          ),
          body: Column(
            children: [
              SyncStatusStrip(
                isOffline: repo.isOffline,
                isSyncing: repo.isLoadingDiscipline,
                lastSyncedAt: repo.lastSyncedAt,
                error: repo.syncError,
                onRetry: () => repo.fetchDiscipline(force: true),
              ),
              const Divider(height: 1, color: AppColors.border),
              Expanded(
                child: RefreshIndicator(
                  onRefresh: () => repo.fetchDiscipline(force: true),
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 32),
                    children: [
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: _StatPill(
                                label: 'Shared Notices',
                                value: '${summary.totalCount}',
                                color: AppColors.wineDeep,
                                bg: AppColors.wineSoft,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: _StatPill(
                                label: 'Active Cases',
                                value: '${summary.activeCount}',
                                color: summary.activeCount > 0
                                    ? const Color(0xFFB45309)
                                    : AppColors.emerald,
                                bg: summary.activeCount > 0
                                    ? const Color(0xFFFEF3C7)
                                    : AppColors.emeraldSoft,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: _StatPill(
                                label: 'Need Reply',
                                value: '${summary.unreadCount}',
                                color: summary.unreadCount > 0
                                    ? AppColors.danger
                                    : AppColors.emerald,
                                bg: summary.unreadCount > 0
                                    ? AppColors.dangerSoft
                                    : AppColors.emeraldSoft,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),
                      if (repo.isLoadingDiscipline && data.incidents.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 40),
                          child: Center(
                            child: CircularProgressIndicator(color: AppColors.wine),
                          ),
                        )
                      else if (data.incidents.isEmpty)
                        const EmptySectionCard(
                          icon: Icons.verified_user_outlined,
                          title: 'No disciplinary notices shared',
                          subtitle:
                              'Only incidents marked for Parent App notification by administration are displayed here.',
                        )
                      else
                        ...data.incidents.map(_buildIncidentCard),
                    ],
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildIncidentCard(DisciplineIncidentItem item) {
    final (sevBg, sevFg) = switch (item.severity) {
      'critical' || 'major' => (AppColors.dangerSoft, AppColors.danger),
      'moderate' => (const Color(0xFFFFEDD5), const Color(0xFFC2410C)),
      _ => (const Color(0xFFFEF3C7), const Color(0xFFB45309)),
    };

    final acknowledged = !item.needsAcknowledgement;

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: item.needsAcknowledgement
              ? AppColors.danger.withValues(alpha: 0.35)
              : AppColors.border,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (item.referenceNo.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.wineSoft,
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    item.referenceNo,
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: AppColors.wineDeep,
                    ),
                  ),
                ),
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: sevBg,
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  item.severity.toUpperCase(),
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    color: sevFg,
                  ),
                ),
              ),
              const Spacer(),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: acknowledged
                      ? AppColors.emeraldSoft
                      : AppColors.dangerSoft,
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  acknowledged ? 'ACKNOWLEDGED' : 'ACTION REQUIRED',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: acknowledged ? AppColors.emerald : AppColors.danger,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            item.offenceName,
            style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w800,
              color: AppColors.textPrimary,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            '${item.categoryName} • ${_fmtDateTime(item.reportedAt)}',
            style: const TextStyle(
              fontSize: 12,
              color: AppColors.textMuted,
              fontWeight: FontWeight.w600,
            ),
          ),
          if (item.location != null && item.location!.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              'Location: ${item.location}',
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textMuted,
              ),
            ),
          ],
          const SizedBox(height: 10),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: AppColors.border),
            ),
            child: Text(
              item.shortDescription.isNotEmpty
                  ? item.shortDescription
                  : 'Disciplinary notice recorded by administration.',
              style: const TextStyle(
                fontSize: 13.5,
                color: AppColors.textPrimary,
                height: 1.4,
              ),
            ),
          ),
          if (item.immediateAction != null &&
              item.immediateAction!.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              'Immediate Step: ${item.immediateAction}',
              style: const TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: AppColors.wineDeep,
              ),
            ),
          ],
          if (item.actions.isNotEmpty) ...[
            const SizedBox(height: 12),
            const Text(
              'Corrective Actions',
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w800,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 6),
            ...item.actions.map((act) {
              final done = act.status == 'completed';
              final overdue = act.status == 'overdue';
              final bg = done
                  ? AppColors.emeraldSoft
                  : overdue
                      ? AppColors.dangerSoft
                      : const Color(0xFFF8F2F4);
              final fg = done
                  ? AppColors.emerald
                  : overdue
                      ? AppColors.danger
                      : AppColors.wineDeep;
              return Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            act.actionType,
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: AppColors.textPrimary,
                            ),
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: bg,
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            act.status.replaceAll('_', ' ').toUpperCase(),
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              color: fg,
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (act.instructions != null &&
                        act.instructions!.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        act.instructions!,
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textMuted,
                        ),
                      ),
                    ],
                    if (act.dueDate != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        'Due: ${_fmtDate(act.dueDate)}',
                        style: const TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: AppColors.textMuted,
                        ),
                      ),
                    ],
                  ],
                ),
              );
            }),
          ],
          if (item.needsAcknowledgement) ...[
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: _acknowledgingId == item.id
                    ? null
                    : () => _acknowledgeNotice(item),
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.wineDeep,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                icon: _acknowledgingId == item.id
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(Icons.check_circle_outline_rounded, size: 18),
                label: const Text(
                  'Acknowledge Notice',
                  style: TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _StatPill extends StatelessWidget {
  final String label;
  final String value;
  final Color color;
  final Color bg;

  const _StatPill({
    required this.label,
    required this.value,
    required this.color,
    required this.bg,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        children: [
          Text(
            value,
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w900,
              color: color,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            label,
            style: TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w700,
              color: color,
            ),
            textAlign: TextAlign.center,
          ),
        ],
      ),
    );
  }
}
