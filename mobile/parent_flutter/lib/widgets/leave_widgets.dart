import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../models/parent_models.dart';
import '../services/parent_repository.dart';
import 'status_widgets.dart';

/// Displays live student campus state: Outside Campus, Active On-Campus Leave (e.g. Medical), or On Campus.
class CampusPresenceCard extends StatelessWidget {
  final LeaveStatusInfo status;
  final VoidCallback? onViewLeaves;

  const CampusPresenceCard({
    super.key,
    required this.status,
    this.onViewLeaves,
  });

  @override
  Widget build(BuildContext context) {
    final active = status.activeLeave;
    final bool isOutside = status.isOutside;
    final bool isOnCampusLeave = !isOutside && status.isOnCampusLeave;

    final Color bgColor;
    final Color borderColor;
    final Color badgeBg;
    final Color badgeFg;
    final IconData icon;
    final String badgeText;
    final String headline;
    final String detail;

    if (isOutside) {
      bgColor = const Color(0xFFFFF5EB);
      borderColor = const Color(0xFFF3C69F);
      badgeBg = const Color(0xFFC25E00);
      badgeFg = Colors.white;
      icon = Icons.directions_walk_rounded;
      badgeText = 'OUTSIDE CAMPUS';
      headline = active?.displayTitle ?? 'Out-Campus Leave Active';
      final parts = <String>[];
      if (active?.formattedStart != null) {
        parts.add('Out: ${active!.formattedStart}');
      }
      if (active?.formattedEnd != null) {
        parts.add('Expected back: ${active!.formattedEnd}');
      }
      if (active?.companionName != null) {
        final rel = active!.companionRelationship != null
            ? ' (${active.companionRelationship})'
            : '';
        parts.add('With: ${active.companionName}$rel');
      }
      detail = parts.isEmpty
          ? 'Student is currently outside campus.'
          : parts.join(' • ');
    } else if (isOnCampusLeave) {
      bgColor = const Color(0xFFEEF5FF);
      borderColor = const Color(0xFFBED6FA);
      badgeBg = const Color(0xFF1E5EB8);
      badgeFg = Colors.white;
      icon = Icons.medical_services_outlined;
      badgeText = 'ON-CAMPUS LEAVE';
      headline = active?.displayTitle ?? 'Inside Campus Leave Active';
      final parts = <String>['Student is on campus (inside leave)'];
      if (active?.formattedStart != null) {
        parts.add('Since ${active!.formattedStart}');
      }
      if (active?.remarks != null) {
        parts.add(active!.remarks!);
      }
      detail = parts.join(' • ');
    } else {
      bgColor = Colors.white;
      borderColor = AppColors.border;
      badgeBg = AppColors.emeraldSoft;
      badgeFg = AppColors.emeraldDark;
      icon = Icons.verified_user_outlined;
      badgeText = 'ON CAMPUS';
      headline = 'Currently Inside Campus';
      detail = 'No active out-campus or on-campus leave right now.';
    }

    return InkWell(
      onTap: onViewLeaves,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: bgColor,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: borderColor),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(9),
              decoration: BoxDecoration(
                color: badgeBg.withValues(alpha: isOutside || isOnCampusLeave ? 0.14 : 1),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(
                icon,
                size: 20,
                color: isOutside || isOnCampusLeave ? badgeBg : AppColors.emeraldDark,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: badgeBg,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          badgeText,
                          style: TextStyle(
                            color: badgeFg,
                            fontSize: 10.5,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.3,
                          ),
                        ),
                      ),
                      const Spacer(),
                      if (onViewLeaves != null)
                        Text(
                          'Leave History →',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            color: isOutside
                                ? const Color(0xFF9A4900)
                                : (isOnCampusLeave
                                    ? const Color(0xFF1E5EB8)
                                    : AppColors.emeraldDark),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    headline,
                    style: const TextStyle(
                      fontSize: 14.5,
                      fontWeight: FontWeight.w800,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    detail,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textMuted,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Future<void> openOutCampusLeaveSheet(
  BuildContext context,
  ParentRepository repository,
) async {
  var start = DateTime.now().add(const Duration(hours: 2));
  var end = start.add(const Duration(days: 1));
  final reasonCtrl = TextEditingController();
  var submitting = false;

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
    ),
    builder: (ctx) {
      return StatefulBuilder(
        builder: (ctx, setModalState) {
          Future<void> pickStart() async {
            final d = await showDatePicker(
              context: ctx,
              initialDate: start,
              firstDate: DateTime.now().subtract(const Duration(days: 1)),
              lastDate: DateTime.now().add(const Duration(days: 90)),
            );
            if (d == null) return;
            if (!ctx.mounted) return;
            final t = await showTimePicker(
              context: ctx,
              initialTime: TimeOfDay.fromDateTime(start),
            );
            setModalState(() {
              start = DateTime(
                d.year,
                d.month,
                d.day,
                t?.hour ?? start.hour,
                t?.minute ?? start.minute,
              );
              if (!end.isAfter(start)) {
                end = start.add(const Duration(hours: 12));
              }
            });
          }

          Future<void> pickEnd() async {
            final d = await showDatePicker(
              context: ctx,
              initialDate: end.isAfter(start) ? end : start,
              firstDate: start,
              lastDate: DateTime.now().add(const Duration(days: 120)),
            );
            if (d == null) return;
            if (!ctx.mounted) return;
            final t = await showTimePicker(
              context: ctx,
              initialTime: TimeOfDay.fromDateTime(end),
            );
            setModalState(() {
              end = DateTime(
                d.year,
                d.month,
                d.day,
                t?.hour ?? end.hour,
                t?.minute ?? end.minute,
              );
            });
          }

          return Padding(
            padding: EdgeInsets.fromLTRB(
              18,
              18,
              18,
              MediaQuery.of(ctx).viewInsets.bottom + 20,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'Out-Campus Leave Request',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.schedule_rounded),
                  title: const Text('Exit Date & Time'),
                  subtitle:
                      Text(DateFormat('dd MMM yyyy, hh:mm a').format(start)),
                  trailing: TextButton(
                    onPressed: pickStart,
                    child: const Text('Change'),
                  ),
                ),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.event_available_rounded),
                  title: const Text('Expected Return'),
                  subtitle:
                      Text(DateFormat('dd MMM yyyy, hh:mm a').format(end)),
                  trailing: TextButton(
                    onPressed: pickEnd,
                    child: const Text('Change'),
                  ),
                ),
                TextField(
                  controller: reasonCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'Reason (optional)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 14),
                FilledButton(
                  onPressed: submitting
                      ? null
                      : () async {
                          setModalState(() => submitting = true);
                          try {
                            final msg = await repository.submitLeaveRequest(
                              start: start,
                              end: end,
                              reason: reasonCtrl.text,
                            );
                            if (!ctx.mounted) return;
                            Navigator.of(ctx).pop();
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(content: Text(msg)),
                            );
                          } catch (e) {
                            setModalState(() => submitting = false);
                            if (!ctx.mounted) return;
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(content: Text(e.toString())),
                            );
                          }
                        },
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.emeraldDark,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                  ),
                  child: submitting
                      ? const SizedBox(
                          height: 18,
                          width: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Text('Submit Leave Request'),
                ),
              ],
            ),
          );
        },
      );
    },
  );
}
