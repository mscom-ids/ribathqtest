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
            final t = await showColumnTimePicker(
              context: ctx,
              initialTime: TimeOfDay.fromDateTime(start),
            );
            if (t == null) return;
            setModalState(() {
              start = DateTime(
                d.year,
                d.month,
                d.day,
                t.hour,
                t.minute,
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
            final t = await showColumnTimePicker(
              context: ctx,
              initialTime: TimeOfDay.fromDateTime(end),
            );
            if (t == null) return;
            setModalState(() {
              end = DateTime(
                d.year,
                d.month,
                d.day,
                t.hour,
                t.minute,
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

Future<TimeOfDay?> showColumnTimePicker({
  required BuildContext context,
  required TimeOfDay initialTime,
}) {
  return showDialog<TimeOfDay>(
    context: context,
    builder: (ctx) => _ColumnTimePickerDialog(initialTime: initialTime),
  );
}

class _ColumnTimePickerDialog extends StatefulWidget {
  final TimeOfDay initialTime;
  const _ColumnTimePickerDialog({required this.initialTime});

  @override
  State<_ColumnTimePickerDialog> createState() =>
      _ColumnTimePickerDialogState();
}

class _ColumnTimePickerDialogState extends State<_ColumnTimePickerDialog> {
  static const double _itemExtent = 38.0;

  late int _hour12; // 1..12
  late int _minute; // 0..59
  late bool _isPm;

  late final ScrollController _hourController;
  late final ScrollController _minuteController;

  @override
  void initState() {
    super.initState();
    _setFromTimeOfDay(widget.initialTime, scroll: false);
    _hourController = ScrollController(
      initialScrollOffset: ((_hour12 - 1) * _itemExtent).clamp(0.0, 9999.0),
    );
    _minuteController = ScrollController(
      initialScrollOffset: (_minute * _itemExtent).clamp(0.0, 9999.0),
    );
  }

  @override
  void dispose() {
    _hourController.dispose();
    _minuteController.dispose();
    super.dispose();
  }

  void _setFromTimeOfDay(TimeOfDay t, {bool scroll = true}) {
    final pm = t.hour >= 12;
    final h12 = t.hourOfPeriod == 0 ? 12 : t.hourOfPeriod;
    setState(() {
      _hour12 = h12;
      _minute = t.minute;
      _isPm = pm;
    });
    if (scroll) {
      if (_hourController.hasClients) {
        _hourController.animateTo(
          ((h12 - 1) * _itemExtent)
              .clamp(0.0, _hourController.position.maxScrollExtent),
          duration: const Duration(milliseconds: 180),
          curve: Curves.easeOut,
        );
      }
      if (_minuteController.hasClients) {
        _minuteController.animateTo(
          (t.minute * _itemExtent)
              .clamp(0.0, _minuteController.position.maxScrollExtent),
          duration: const Duration(milliseconds: 180),
          curve: Curves.easeOut,
        );
      }
    }
  }

  TimeOfDay _toTimeOfDay() {
    final hour24 = _isPm
        ? (_hour12 == 12 ? 12 : _hour12 + 12)
        : (_hour12 == 12 ? 0 : _hour12);
    return TimeOfDay(hour: hour24, minute: _minute);
  }

  String _formattedHeader() {
    final h = _hour12.toString().padLeft(2, '0');
    final m = _minute.toString().padLeft(2, '0');
    return '$h:$m ${_isPm ? 'PM' : 'AM'}';
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 328),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
              child: Row(
                children: [
                  const Expanded(
                    child: Text(
                      'Select Time',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textMuted,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: AppColors.emeraldSoft,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      _formattedHeader(),
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: AppColors.emeraldDark,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            SizedBox(
              height: 236,
              child: Row(
                children: [
                  Expanded(
                    child: ListView.builder(
                      controller: _hourController,
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      itemExtent: _itemExtent,
                      itemCount: 12,
                      itemBuilder: (context, idx) {
                        final val = idx + 1;
                        final selected = val == _hour12;
                        return _TimeColumnCell(
                          label: val.toString().padLeft(2, '0'),
                          selected: selected,
                          onTap: () => setState(() => _hour12 = val),
                        );
                      },
                    ),
                  ),
                  Container(width: 1, color: AppColors.border),
                  Expanded(
                    child: ListView.builder(
                      controller: _minuteController,
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      itemExtent: _itemExtent,
                      itemCount: 60,
                      itemBuilder: (context, idx) {
                        final selected = idx == _minute;
                        return _TimeColumnCell(
                          label: idx.toString().padLeft(2, '0'),
                          selected: selected,
                          onTap: () => setState(() => _minute = idx),
                        );
                      },
                    ),
                  ),
                  Container(width: 1, color: AppColors.border),
                  SizedBox(
                    width: 66,
                    child: ListView(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      children: [
                        _TimeColumnCell(
                          label: 'AM',
                          selected: !_isPm,
                          onTap: () => setState(() => _isPm = false),
                        ),
                        _TimeColumnCell(
                          label: 'PM',
                          selected: _isPm,
                          onTap: () => setState(() => _isPm = true),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 8, 12, 8),
              child: Row(
                children: [
                  TextButton(
                    onPressed: () =>
                        _setFromTimeOfDay(TimeOfDay.now(), scroll: true),
                    child: const Text(
                      'Now',
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        color: AppColors.emeraldDark,
                      ),
                    ),
                  ),
                  const Spacer(),
                  TextButton(
                    onPressed: () => Navigator.of(context).pop(null),
                    child: const Text('Cancel'),
                  ),
                  const SizedBox(width: 4),
                  FilledButton(
                    onPressed: () => Navigator.of(context).pop(_toTimeOfDay()),
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.emeraldDark,
                      padding: const EdgeInsets.symmetric(
                          horizontal: 18, vertical: 8),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(8),
                      ),
                    ),
                    child: const Text('OK'),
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

class _TimeColumnCell extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _TimeColumnCell({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Container(
        height: _ColumnTimePickerDialogState._itemExtent,
        margin: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(
          color: selected ? const Color(0xFFE6F4F0) : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        alignment: Alignment.center,
        child: Text(
          label,
          style: TextStyle(
            fontSize: 15,
            fontWeight: selected ? FontWeight.w800 : FontWeight.w500,
            color: selected ? AppColors.emeraldDark : AppColors.textPrimary,
          ),
        ),
      ),
    );
  }
}
