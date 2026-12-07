import 'package:flutter/material.dart';

import '../../models/parent_models.dart';
import '../../services/parent_repository.dart';
import '../../widgets/leave_widgets.dart';
import '../../widgets/status_widgets.dart';

class LeavesTab extends StatefulWidget {
  final ParentRepository repository;

  const LeavesTab({super.key, required this.repository});

  @override
  State<LeavesTab> createState() => _LeavesTabState();
}

class _LeavesTabState extends State<LeavesTab> {
  String _filter = 'all'; // 'all', 'outside', 'on_campus', 'institutional'

  @override
  Widget build(BuildContext context) {
    final repo = widget.repository;
    final leavesData = repo.leavesData;
    final home = repo.homeData;
    final leaveStatus =
        leavesData?.leaveStatus ?? home?.leaveStatus ?? const LeaveStatusInfo();
    final outsideDays = leavesData?.outsideLeaves ?? home?.outsideLeaves ?? 0;
    final onCampusDays =
        leavesData?.onCampusLeaves ?? home?.onCampusLeaves ?? 0;
    final institutionalDays =
        leavesData?.institutionalLeaves ?? home?.institutionalLeaves ?? 0;
    final allHistory = leavesData?.history ?? const <LeaveRecord>[];

    final filtered = _filter == 'all'
        ? allHistory
        : allHistory.where((item) => item.categoryKind == _filter).toList();

    return RefreshIndicator(
      onRefresh: repo.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 100),
        children: [
          CampusPresenceCard(status: leaveStatus),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () => openOutCampusLeaveSheet(context, repo),
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.wineDeep,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 13),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
              ),
            ),
            icon: const Icon(Icons.flight_takeoff_rounded),
            label: const Text(
              'Request Out-Campus Leave',
              style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
            ),
          ),
          const SizedBox(height: 14),
          SectionCard(
            title: 'Monthly Leave Breakdown',
            child: Row(
              children: [
                _LeaveSummaryStat(
                  label: 'Out-Campus',
                  value: '$outsideDays',
                  color: AppColors.wineMid,
                ),
                const SizedBox(width: 8),
                _LeaveSummaryStat(
                  label: 'On-Campus',
                  value: '$onCampusDays',
                  color: AppColors.wine,
                ),
                const SizedBox(width: 8),
                _LeaveSummaryStat(
                  label: 'Institutional',
                  value: '$institutionalDays',
                  color: AppColors.richBrown,
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                _FilterChipBtn(
                  label: 'All (${allHistory.length})',
                  selected: _filter == 'all',
                  onTap: () => setState(() => _filter = 'all'),
                ),
                const SizedBox(width: 8),
                _FilterChipBtn(
                  label: 'Out-Campus',
                  selected: _filter == 'outside',
                  onTap: () => setState(() => _filter = 'outside'),
                ),
                const SizedBox(width: 8),
                _FilterChipBtn(
                  label: 'On-Campus',
                  selected: _filter == 'on_campus',
                  onTap: () => setState(() => _filter = 'on_campus'),
                ),
                const SizedBox(width: 8),
                _FilterChipBtn(
                  label: 'Institutional',
                  selected: _filter == 'institutional',
                  onTap: () => setState(() => _filter = 'institutional'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          if (filtered.isEmpty)
            const EmptySectionCard(
              icon: Icons.event_available_outlined,
              title: 'No leave records found',
              subtitle:
                  'Out-campus movements, on-campus medical/internal leaves, and institutional leaves will appear here.',
            )
          else
            ...filtered.map(
              (item) => _LeaveHistoryCard(
                record: item,
                onEdit: item.canEdit
                    ? () => openOutCampusLeaveSheet(
                          context,
                          repo,
                          initialRecord: item,
                        )
                    : null,
                onCancel: item.canCancel
                    ? () => _confirmCancelLeave(item)
                    : null,
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _confirmCancelLeave(LeaveRecord record) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Cancel Leave Request'),
        content: const Text(
          'Are you sure you want to cancel this pending out-campus leave request?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Keep'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Cancel Request'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      final msg = await widget.repository.cancelLeaveRequest(record.id);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(msg)),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    }
  }
}

class _LeaveSummaryStat extends StatelessWidget {
  final String label;
  final String value;
  final Color color;

  const _LeaveSummaryStat({
    required this.label,
    required this.value,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          children: [
            Text(
              value,
              style: TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.w800,
                color: color,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              '$label days',
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: AppColors.textMuted,
              ),
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }
}

class _FilterChipBtn extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _FilterChipBtn({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return ChoiceChip(
      label: Text(
        label,
        style: TextStyle(
          fontSize: 12.5,
          fontWeight: FontWeight.w700,
          color: selected ? AppColors.wine : AppColors.textMuted,
        ),
      ),
      selected: selected,
      selectedColor: AppColors.wineSoft,
      backgroundColor: Colors.white,
      side: BorderSide(
        color: selected ? AppColors.wine : AppColors.border,
      ),
      onSelected: (_) => onTap(),
    );
  }
}

class _LeaveHistoryCard extends StatelessWidget {
  final LeaveRecord record;
  final VoidCallback? onEdit;
  final VoidCallback? onCancel;

  const _LeaveHistoryCard({
    required this.record,
    this.onEdit,
    this.onCancel,
  });

  @override
  Widget build(BuildContext context) {
    final isLateReturn = record.isLateReturn;
    final isReturnedOnTime = record.isReturnedOnTime;
    final Color statusBg;
    final Color statusFg;
    switch (record.status) {
      case 'outside':
        statusBg = AppColors.wineSoft;
        statusFg = AppColors.wineDeep;
        break;
      case 'approved':
        statusBg = const Color(0xFFF3E8FF);
        statusFg = const Color(0xFF6D28D9);
        break;
      case 'pending':
        if (record.isChangesRequested) {
          statusBg = const Color(0xFFFFEDD5);
          statusFg = const Color(0xFFC2410C);
        } else {
          statusBg = const Color(0xFFFEF3C7);
          statusFg = const Color(0xFFB45309);
        }
        break;
      case 'rejected':
        statusBg = AppColors.dangerSoft;
        statusFg = AppColors.danger;
        break;
      case 'cancelled':
        statusBg = const Color(0xFFF3F4F6);
        statusFg = const Color(0xFF4B5563);
        break;
      case 'returned':
      case 'completed':
        if (isLateReturn) {
          statusBg = AppColors.dangerSoft;
          statusFg = AppColors.danger;
        } else {
          statusBg = AppColors.emeraldSoft;
          statusFg = AppColors.emerald;
        }
        break;
      default:
        statusBg = AppColors.wineSoft;
        statusFg = AppColors.wineDeep;
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: record.isActive ? AppColors.winePale : Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: record.isActive
                ? statusFg.withValues(alpha: 0.4)
                : isLateReturn
                    ? const Color(0xFFE7B6BF)
                    : isReturnedOnTime
                        ? const Color(0xFFBCE3CA)
                        : AppColors.border,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    record.displayTitle,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                  decoration: BoxDecoration(
                    color: statusBg,
                    borderRadius: BorderRadius.circular(9),
                  ),
                  child: Text(
                    record.statusLabel,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: statusFg,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(
                record.typeLabel,
                style: const TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                  color: AppColors.textMuted,
                ),
              ),
            ),
            const SizedBox(height: 8),
            if (record.formattedStart != null)
              _MetaLine(
                icon: Icons.login_rounded,
                label: record.isOnCampusLeave ? 'Started' : 'Exit',
                value: record.formattedStart!,
              ),
            if (record.formattedEnd != null)
              _MetaLine(
                icon: Icons.schedule_rounded,
                label: 'Expected Return',
                value: record.formattedEnd!,
              ),
            if (record.formattedReturn != null)
              _MetaLine(
                icon: Icons.assignment_turned_in_outlined,
                label: record.isOnCampusLeave ? 'Completed' : 'Returned',
                value: record.formattedReturn!,
                highlightColor:
                    isLateReturn ? AppColors.danger : AppColors.emerald,
              ),
            if (record.companionName != null)
              _MetaLine(
                icon: Icons.person_outline_rounded,
                label: 'Going With',
                value: record.companionRelationship != null
                    ? '${record.companionName} (${record.companionRelationship})'
                    : record.companionName!,
              ),
            if (record.isChangesRequested && record.reviewNote != null) ...[
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFF7ED),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFFDBA74)),
                ),
                child: Text(
                  'Mentor note: ${record.reviewNote}',
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF9A3412),
                  ),
                ),
              ),
            ] else if (record.isTimesAdjusted &&
                record.reviewNote != null) ...[
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFF5F3FF),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFD8B4FE)),
                ),
                child: Text(
                  'Adjusted schedule: ${record.reviewNote}',
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF6D28D9),
                  ),
                ),
              ),
            ],
            if (record.remarks != null &&
                record.remarks!.toLowerCase() !=
                    record.displayTitle.toLowerCase() &&
                record.remarks != record.reviewNote)
              _MetaLine(
                icon: Icons.notes_rounded,
                label: 'Notes',
                value: record.remarks!,
              ),
            if (onEdit != null || onCancel != null) ...[
              const SizedBox(height: 10),
              Row(
                children: [
                  if (onEdit != null)
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: onEdit,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: AppColors.wineDeep,
                          side: const BorderSide(color: AppColors.border),
                          padding: const EdgeInsets.symmetric(vertical: 9),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                        icon: const Icon(Icons.edit_outlined, size: 16),
                        label: Text(
                          record.isChangesRequested
                              ? 'Update & Resubmit'
                              : 'Edit Request',
                          style: const TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                  if (onEdit != null && onCancel != null)
                    const SizedBox(width: 8),
                  if (onCancel != null)
                    OutlinedButton.icon(
                      onPressed: onCancel,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.danger,
                        side: const BorderSide(color: Color(0xFFE9BCC5)),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 9,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      icon: const Icon(Icons.close_rounded, size: 16),
                      label: const Text(
                        'Cancel',
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _MetaLine extends StatelessWidget {
  final IconData icon;
  final String label;
  final String value;
  final Color? highlightColor;

  const _MetaLine({
    required this.icon,
    required this.label,
    required this.value,
    this.highlightColor,
  });

  @override
  Widget build(BuildContext context) {
    final iconColor = highlightColor ?? AppColors.textMuted;
    final valueColor = highlightColor ?? AppColors.textPrimary;
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 15, color: iconColor),
          const SizedBox(width: 6),
          Text(
            '$label: ',
            style: TextStyle(
              fontSize: 12.5,
              color: highlightColor ?? AppColors.textMuted,
              fontWeight: FontWeight.w600,
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: TextStyle(
                fontSize: 12.5,
                color: valueColor,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
