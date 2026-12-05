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
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          CampusPresenceCard(status: leaveStatus),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () => openOutCampusLeaveSheet(context, repo),
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.emeraldDark,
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
                  color: const Color(0xFFB55D1B),
                ),
                const SizedBox(width: 8),
                _LeaveSummaryStat(
                  label: 'On-Campus',
                  value: '$onCampusDays',
                  color: const Color(0xFF1E5EB8),
                ),
                const SizedBox(width: 8),
                _LeaveSummaryStat(
                  label: 'Institutional',
                  value: '$institutionalDays',
                  color: AppColors.emeraldDark,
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
            ...filtered.map((item) => _LeaveHistoryCard(record: item)),
        ],
      ),
    );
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
          color: selected ? AppColors.emeraldDark : AppColors.textMuted,
        ),
      ),
      selected: selected,
      selectedColor: AppColors.emeraldSoft,
      backgroundColor: Colors.white,
      side: BorderSide(
        color: selected ? AppColors.emerald : AppColors.border,
      ),
      onSelected: (_) => onTap(),
    );
  }
}

class _LeaveHistoryCard extends StatelessWidget {
  final LeaveRecord record;

  const _LeaveHistoryCard({required this.record});

  @override
  Widget build(BuildContext context) {
    final isLateReturn = record.status == 'returned' &&
        record.returnStatus?.toLowerCase() == 'late';
    final Color statusBg;
    final Color statusFg;
    switch (record.status) {
      case 'outside':
        statusBg = const Color(0xFFFFF0E0);
        statusFg = const Color(0xFFC25E00);
        break;
      case 'approved':
        statusBg = const Color(0xFFE7F0FF);
        statusFg = const Color(0xFF1E5EB8);
        break;
      case 'pending':
        statusBg = const Color(0xFFFFF8E1);
        statusFg = const Color(0xFF9C6F00);
        break;
      case 'cancelled':
      case 'rejected':
        statusBg = const Color(0xFFFFEBEE);
        statusFg = const Color(0xFFB3261E);
        break;
      default:
        if (isLateReturn) {
          statusBg = const Color(0xFFFFEBEE);
          statusFg = const Color(0xFFB3261E);
        } else {
          statusBg = AppColors.emeraldSoft;
          statusFg = AppColors.emeraldDark;
        }
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: record.isActive
                ? statusFg.withValues(alpha: 0.4)
                : isLateReturn
                    ? const Color(0xFFE5B5B2)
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
                    isLateReturn ? const Color(0xFFB3261E) : null,
              ),
            if (record.companionName != null)
              _MetaLine(
                icon: Icons.person_outline_rounded,
                label: 'Going With',
                value: record.companionRelationship != null
                    ? '${record.companionName} (${record.companionRelationship})'
                    : record.companionName!,
              ),
            if (record.remarks != null &&
                record.remarks!.toLowerCase() !=
                    record.displayTitle.toLowerCase())
              _MetaLine(
                icon: Icons.notes_rounded,
                label: 'Notes',
                value: record.remarks!,
              ),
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
