import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../models/parent_models.dart';
import '../services/parent_repository.dart';
import '../widgets/status_widgets.dart';
import 'discipline_screen.dart';
import 'finance_screen.dart';

class MoreHubScreen extends StatelessWidget {
  final ParentRepository repository;
  final VoidCallback onOpenLeaves;
  final VoidCallback onOpenProfile;

  const MoreHubScreen({
    super.key,
    required this.repository,
    required this.onOpenLeaves,
    required this.onOpenProfile,
  });

  static String _fmtInr(double amount) {
    final fmt = NumberFormat.currency(
      locale: 'en_IN',
      symbol: '₹',
      decimalDigits: amount % 1 == 0 ? 0 : 2,
    );
    return fmt.format(amount);
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: repository,
      builder: (context, _) {
        final child = repository.activeChild;
        final profile = repository.profileData;
        final home = repository.homeData;
        final financeSummary =
            repository.financeData?.summary ??
                home?.financeSummary ??
                const FinanceSummary();
        final disciplineSummary =
            repository.disciplineData?.summary ??
                home?.disciplineSummary ??
                const DisciplineSummary();
        final pendingLeaves = home?.pendingLeavesCount ?? 0;

        final hasDue = financeSummary.totalDue > 0;
        final financeSubtitle = hasDue
            ? '${_fmtInr(financeSummary.totalDue)} due balance'
            : financeSummary.totalPaid > 0
                ? 'No pending payment • ${_fmtInr(financeSummary.totalPaid)} paid'
                : 'No pending payment';

        final unreadDisc = disciplineSummary.unreadCount;
        final activeDisc = disciplineSummary.activeCount;
        final discSubtitle = unreadDisc > 0
            ? '$unreadDisc unread notice${unreadDisc == 1 ? '' : 's'} needing reply'
            : activeDisc > 0
                ? '$activeDisc active notice${activeDisc == 1 ? '' : 's'}'
                : disciplineSummary.totalCount > 0
                    ? '${disciplineSummary.totalCount} resolved record(s)'
                    : 'No records shared';

        final leavesSubtitle = pendingLeaves > 0
            ? '$pendingLeaves pending request${pendingLeaves == 1 ? '' : 's'} awaiting approval'
            : 'Out-campus leave requests & history';

        return Scaffold(
          backgroundColor: AppColors.surface,
          appBar: AppBar(
            backgroundColor: Colors.white,
            surfaceTintColor: Colors.white,
            foregroundColor: AppColors.wineDeep,
            elevation: 0,
            title: const Text(
              'More Services',
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 17,
                color: AppColors.wineDeep,
              ),
            ),
          ),
          body: ListView(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 32),
            children: [
              if (child != null)
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    gradient: AppColors.heroGradient,
                    borderRadius: BorderRadius.circular(18),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              profile?.name ?? child.name,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              'Adm No: ${child.admNo}${child.standard != null ? ' • ${child.standard}' : ''}',
                              style: const TextStyle(
                                color: Color(0xFFF3DCDF),
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              const SizedBox(height: 16),
              _HubTile(
                icon: Icons.account_balance_wallet_rounded,
                iconBg: hasDue ? AppColors.dangerSoft : AppColors.emeraldSoft,
                iconColor: hasDue ? AppColors.danger : AppColors.emerald,
                title: 'Finance & Fees',
                subtitle: financeSubtitle,
                badgeText: hasDue ? 'DUE' : 'CLEAR',
                badgeBg: hasDue ? AppColors.dangerSoft : AppColors.emeraldSoft,
                badgeFg: hasDue ? AppColors.danger : AppColors.emerald,
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => FinanceScreen(repository: repository),
                    ),
                  );
                },
              ),
              _HubTile(
                icon: Icons.gavel_rounded,
                iconBg: unreadDisc > 0
                    ? AppColors.dangerSoft
                    : activeDisc > 0
                        ? const Color(0xFFFEF3C7)
                        : AppColors.wineSoft,
                iconColor: unreadDisc > 0
                    ? AppColors.danger
                    : activeDisc > 0
                        ? const Color(0xFFB45309)
                        : AppColors.wineDeep,
                title: 'Disciplinary Notices',
                subtitle: discSubtitle,
                badgeText: unreadDisc > 0
                    ? 'ACTION REQUIRED'
                    : activeDisc > 0
                        ? 'ACTIVE'
                        : null,
                badgeBg: unreadDisc > 0
                    ? AppColors.dangerSoft
                    : const Color(0xFFFEF3C7),
                badgeFg: unreadDisc > 0
                    ? AppColors.danger
                    : const Color(0xFFB45309),
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => DisciplineScreen(repository: repository),
                    ),
                  );
                },
              ),
              _HubTile(
                icon: Icons.event_note_rounded,
                iconBg: pendingLeaves > 0
                    ? const Color(0xFFFEF3C7)
                    : AppColors.wineSoft,
                iconColor: pendingLeaves > 0
                    ? const Color(0xFFB45309)
                    : AppColors.wineDeep,
                title: 'Leaves & Approvals',
                subtitle: leavesSubtitle,
                badgeText: pendingLeaves > 0 ? 'PENDING' : null,
                badgeBg: const Color(0xFFFEF3C7),
                badgeFg: const Color(0xFFB45309),
                onTap: () {
                  Navigator.of(context).pop();
                  onOpenLeaves();
                },
              ),
              _HubTile(
                icon: Icons.person_outline_rounded,
                iconBg: AppColors.wineSoft,
                iconColor: AppColors.wineDeep,
                title: 'Student Profile & Settings',
                subtitle: 'Student profile, achievements, sync & notifications',
                onTap: () {
                  Navigator.of(context).pop();
                  onOpenProfile();
                },
              ),
            ],
          ),
        );
      },
    );
  }
}

class _HubTile extends StatelessWidget {
  final IconData icon;
  final Color iconBg;
  final Color iconColor;
  final String title;
  final String subtitle;
  final String? badgeText;
  final Color? badgeBg;
  final Color? badgeFg;
  final VoidCallback onTap;

  const _HubTile({
    required this.icon,
    required this.iconBg,
    required this.iconColor,
    required this.title,
    required this.subtitle,
    this.badgeText,
    this.badgeBg,
    this.badgeFg,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(18),
        child: Padding(
          padding: const EdgeInsets.all(15),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(11),
                decoration: BoxDecoration(
                  color: iconBg,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(icon, color: iconColor, size: 22),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            title,
                            style: const TextStyle(
                              fontSize: 15.5,
                              fontWeight: FontWeight.w800,
                              color: AppColors.textPrimary,
                            ),
                          ),
                        ),
                        if (badgeText != null)
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: badgeBg ?? AppColors.wineSoft,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              badgeText!,
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w800,
                                color: badgeFg ?? AppColors.wineDeep,
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      subtitle,
                      style: const TextStyle(
                        fontSize: 12.5,
                        color: AppColors.textMuted,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              const Icon(
                Icons.chevron_right_rounded,
                color: AppColors.textMuted,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
