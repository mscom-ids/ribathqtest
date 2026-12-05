import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../models/parent_models.dart';
import 'status_widgets.dart';

class StudentBadgesSection extends StatefulWidget {
  final List<StudentBadge> badges;
  final bool isSyncing;

  const StudentBadgesSection({
    super.key,
    required this.badges,
    this.isSyncing = false,
  });

  @override
  State<StudentBadgesSection> createState() => _StudentBadgesSectionState();
}

class _StudentBadgesSectionState extends State<StudentBadgesSection> {
  bool _expanded = false;

  @override
  Widget build(BuildContext context) {
    final badges = widget.badges;
    final collapseLimit = MediaQuery.sizeOf(context).width >= 600 ? 10 : 6;
    final showToggle = badges.length > collapseLimit;
    final visible = (_expanded || !showToggle)
        ? badges
        : badges.take(collapseLimit).toList();
    final remaining = badges.length - visible.length;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFFF3F4F6),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Text(
                'Badges',
                style: TextStyle(
                  fontSize: 16.5,
                  fontWeight: FontWeight.w800,
                  color: AppColors.textPrimary,
                ),
              ),
              const SizedBox(width: 6),
              const Icon(
                Icons.verified_rounded,
                size: 18,
                color: AppColors.emeraldDark,
              ),
              const Spacer(),
              if (widget.isSyncing && badges.isEmpty)
                const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              else
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Text(
                    '${badges.length} Earned',
                    style: const TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w800,
                      color: AppColors.emeraldDark,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 14),
          if (badges.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: AppColors.border),
              ),
              child: Text(
                widget.isSyncing
                    ? 'Checking monthly Top 10, O grades, Exam A+/A++, and Juz milestones...'
                    : 'No badges earned yet. Badges are awarded for Monthly Top 10 (checked 5th of next month), Monthly Grade O, Exam A+/A++, every 5 Juz completed, and completing all 30 Juz.',
                style: const TextStyle(
                  fontSize: 12.5,
                  color: AppColors.textMuted,
                  height: 1.4,
                ),
              ),
            )
          else ...[
            LayoutBuilder(
              builder: (context, constraints) {
                final availableWidth = constraints.maxWidth;
                if (availableWidth >= 460) {
                  return Align(
                    alignment: Alignment.centerLeft,
                    child: Wrap(
                      spacing: 14,
                      runSpacing: 12,
                      children: visible.map((badge) {
                        return InkWell(
                          onTap: () => showBadgeDetailDialog(context, badge),
                          borderRadius: BorderRadius.circular(12),
                          child: Padding(
                            padding: const EdgeInsets.all(4),
                            child: HexBadgeCrest(badge: badge, width: 96),
                          ),
                        );
                      }).toList(),
                    ),
                  );
                }
                final cellBadgeWidth = math.min(
                    96.0, math.max(72.0, ((availableWidth - 20) / 3) - 4));
                final rowHeight = cellBadgeWidth * 1.12 + 10;
                return GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 3,
                    mainAxisSpacing: 10,
                    crossAxisSpacing: 10,
                    mainAxisExtent: rowHeight,
                  ),
                  itemCount: visible.length,
                  itemBuilder: (context, index) {
                    final badge = visible[index];
                    return InkWell(
                      onTap: () => showBadgeDetailDialog(context, badge),
                      borderRadius: BorderRadius.circular(12),
                      child: Center(
                        child: HexBadgeCrest(badge: badge, width: cellBadgeWidth),
                      ),
                    );
                  },
                );
              },
            ),
            if (showToggle) ...[
              const SizedBox(height: 10),
              InkWell(
                onTap: () => setState(() => _expanded = !_expanded),
                borderRadius: BorderRadius.circular(8),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Text(
                    _expanded
                        ? 'Show fewer badges'
                        : 'Tap to view $remaining more badge${remaining == 1 ? '' : 's'}',
                    style: const TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF9E1F28),
                    ),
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

void showBadgeDetailDialog(BuildContext context, StudentBadge badge) {
  showDialog<void>(
    context: context,
    builder: (ctx) => Dialog(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 440),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 18, 18, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  HexBadgeCrest(badge: badge, width: 98),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'RIBATHUL QURAN',
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            letterSpacing: 0.7,
                            color: AppColors.textMuted,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          badge.title,
                          style: const TextStyle(
                            fontSize: 16.5,
                            fontWeight: FontWeight.w800,
                            color: AppColors.textPrimary,
                            height: 1.2,
                          ),
                        ),
                        if (badge.subtitle != null &&
                            badge.subtitle!.isNotEmpty) ...[
                          const SizedBox(height: 6),
                          Text(
                            badge.subtitle!,
                            style: const TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                              color: AppColors.emeraldDark,
                            ),
                          ),
                        ],
                        const SizedBox(height: 8),
                        Text(
                          badge.description,
                          style: const TextStyle(
                            fontSize: 12.5,
                            color: AppColors.textMuted,
                            height: 1.38,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Awarded: ${badge.awardedLabel}',
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: AppColors.textPrimary,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: () => Navigator.of(ctx).pop(),
                  child: const Text('Close'),
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

class HexBadgeCrest extends StatelessWidget {
  final StudentBadge badge;
  final double width;

  const HexBadgeCrest({
    super.key,
    required this.badge,
    this.width = 96,
  });

  @override
  Widget build(BuildContext context) {
    final palette = _paletteForStyle(badge.style);
    final height = width * 1.12;
    final hasRibbon = badge.ribbon != null && badge.ribbon!.trim().isNotEmpty;

    return SizedBox(
      width: width,
      height: height,
      child: Stack(
        alignment: Alignment.center,
        clipBehavior: Clip.none,
        children: [
          Positioned.fill(
            top: width * 0.08,
            child: CustomPaint(
              painter: _HexShieldPainter(
                fillColor: palette.shieldFill,
                shadeColor: palette.shieldShade,
                borderColor: palette.goldBorder,
              ),
            ),
          ),
          // Top circular crest medallion overlapping apex
          Positioned(
            top: 0,
            child: Container(
              width: width * 0.27,
              height: width * 0.27,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: palette.medallionInner,
                border: Border.all(
                  color: palette.medallionRim,
                  width: math.max(1.8, width * 0.025),
                ),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x33000000),
                    blurRadius: 3,
                    offset: Offset(0, 1),
                  ),
                ],
              ),
              child: Icon(
                _crestMiniIcon(badge.icon),
                size: width * 0.14,
                color: palette.goldBorder,
              ),
            ),
          ),
          if (!hasRibbon) ...[
            Positioned(
              top: width * 0.31,
              child: Icon(
                _centerIcon(badge.icon),
                size: width * 0.27,
                color: Colors.white.withValues(alpha: 0.94),
              ),
            ),
            Positioned(
              left: width * 0.12,
              right: width * 0.12,
              bottom: width * 0.2,
              child: Text(
                badge.shortLabel,
                textAlign: TextAlign.center,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: Colors.white,
                  fontSize: math.max(8.8, width * 0.095),
                  fontWeight: FontWeight.w700,
                  height: 1.15,
                ),
              ),
            ),
          ] else ...[
            // Optional central ribbon banner (TOP 10, TOPPER, OUTSTANDING, A++, FINISHER, 5 JUZ...)
            Positioned(
              top: width * 0.34,
              child: SizedBox(
                width: width * 1.06,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      padding: EdgeInsets.symmetric(
                        horizontal: width * 0.06,
                        vertical: width * 0.036,
                      ),
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          colors: [
                            palette.ribbonStart,
                            palette.ribbonEnd,
                          ],
                        ),
                        borderRadius: BorderRadius.circular(4),
                        boxShadow: const [
                          BoxShadow(
                            color: Color(0x40000000),
                            blurRadius: 3,
                            offset: Offset(0, 1.5),
                          ),
                        ],
                      ),
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          badge.ribbon!.toUpperCase(),
                          maxLines: 1,
                          style: TextStyle(
                            color: palette.ribbonText,
                            fontSize: math.max(9.0, width * 0.098),
                            fontWeight: FontWeight.w900,
                            letterSpacing: 0.5,
                          ),
                        ),
                      ),
                    ),
                    SizedBox(height: width * 0.055),
                    Padding(
                      padding: EdgeInsets.symmetric(horizontal: width * 0.12),
                      child: Text(
                        badge.shortLabel,
                        textAlign: TextAlign.center,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: math.max(8.6, width * 0.094),
                          fontWeight: FontWeight.w700,
                          height: 1.15,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  IconData _centerIcon(String iconKey) {
    switch (iconKey) {
      case 'trophy':
        return Icons.emoji_events_outlined;
      case 'star':
        return Icons.auto_awesome_rounded;
      case 'exam':
        return Icons.workspace_premium_outlined;
      case 'crown':
        return Icons.military_tech_rounded;
      default:
        return Icons.menu_book_rounded;
    }
  }

  IconData _crestMiniIcon(String iconKey) {
    switch (iconKey) {
      case 'trophy':
        return Icons.emoji_events_rounded;
      case 'star':
        return Icons.star_rounded;
      case 'exam':
        return Icons.school_rounded;
      case 'crown':
        return Icons.auto_awesome_rounded;
      default:
        return Icons.bookmark_rounded;
    }
  }

  _BadgePalette _paletteForStyle(String style) {
    switch (style) {
      case 'bronze_finisher':
        return const _BadgePalette(
          shieldFill: Color(0xFF0E387A),
          shieldShade: Color(0xFF0A2A60),
          goldBorder: Color(0xFFD9AE48),
          medallionInner: Color(0xFF7A281A),
          medallionRim: Color(0xFFD5A946),
          ribbonStart: Color(0xFFB38B3A),
          ribbonEnd: Color(0xFF9C7428),
          ribbonText: Colors.white,
        );
      case 'crimson_gold':
        return const _BadgePalette(
          shieldFill: Color(0xFF132D6B),
          shieldShade: Color(0xFF0C2052),
          goldBorder: Color(0xFFE3B94B),
          medallionInner: Color(0xFF8B1E24),
          medallionRim: Color(0xFFE3B94B),
          ribbonStart: Color(0xFFC98C1A),
          ribbonEnd: Color(0xFFAE710C),
          ribbonText: Colors.white,
        );
      case 'emerald_gold':
        return const _BadgePalette(
          shieldFill: Color(0xFF0E4A3E),
          shieldShade: Color(0xFF09362D),
          goldBorder: Color(0xFFD8AF4A),
          medallionInner: Color(0xFF7A281A),
          medallionRim: Color(0xFFD8AF4A),
          ribbonStart: Color(0xFFC59B27),
          ribbonEnd: Color(0xFFA77F18),
          ribbonText: Colors.white,
        );
      case 'navy_silver':
        return const _BadgePalette(
          shieldFill: Color(0xFF103A7C),
          shieldShade: Color(0xFF0B2C61),
          goldBorder: Color(0xFFD4AC4D),
          medallionInner: Color(0xFF7A281A),
          medallionRim: Color(0xFFD4AC4D),
          ribbonStart: Color(0xFF9FA5AC),
          ribbonEnd: Color(0xFF818890),
          ribbonText: Colors.white,
        );
      default: // navy_gold
        return const _BadgePalette(
          shieldFill: Color(0xFF0E387A),
          shieldShade: Color(0xFF09295D),
          goldBorder: Color(0xFFD7AE4A),
          medallionInner: Color(0xFF7A281A),
          medallionRim: Color(0xFFD7AE4A),
          ribbonStart: Color(0xFFB88E38),
          ribbonEnd: Color(0xFF997123),
          ribbonText: Colors.white,
        );
    }
  }
}

class _BadgePalette {
  final Color shieldFill;
  final Color shieldShade;
  final Color goldBorder;
  final Color medallionInner;
  final Color medallionRim;
  final Color ribbonStart;
  final Color ribbonEnd;
  final Color ribbonText;

  const _BadgePalette({
    required this.shieldFill,
    required this.shieldShade,
    required this.goldBorder,
    required this.medallionInner,
    required this.medallionRim,
    required this.ribbonStart,
    required this.ribbonEnd,
    required this.ribbonText,
  });
}

class _HexShieldPainter extends CustomPainter {
  final Color fillColor;
  final Color shadeColor;
  final Color borderColor;

  _HexShieldPainter({
    required this.fillColor,
    required this.shadeColor,
    required this.borderColor,
  });

  Path _hexPath(Size size, double inset) {
    final w = size.width;
    final h = size.height;
    final cx = w / 2;
    final left = inset;
    final right = w - inset;
    final top = inset;
    final bottom = h - inset;
    final topShoulderY = h * 0.24 + inset * 0.5;
    final bottomShoulderY = h * 0.76 - inset * 0.5;

    return Path()
      ..moveTo(cx, top)
      ..lineTo(right, topShoulderY)
      ..lineTo(right, bottomShoulderY)
      ..lineTo(cx, bottom)
      ..lineTo(left, bottomShoulderY)
      ..lineTo(left, topShoulderY)
      ..close();
  }

  @override
  void paint(Canvas canvas, Size size) {
    final outer = _hexPath(size, 0);
    final inner = _hexPath(size, size.width * 0.048);

    // Metallic bevel base fill + right-half subtle shadow matching the reference badge
    canvas.drawPath(outer, Paint()..color = fillColor);

    canvas.save();
    canvas.clipPath(outer);
    canvas.drawRect(
      Rect.fromLTWH(size.width / 2, 0, size.width / 2, size.height),
      Paint()..color = shadeColor,
    );
    canvas.restore();

    // Inner thin gold hexagon border
    canvas.drawPath(
      inner,
      Paint()
        ..color = borderColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = math.max(1.4, size.width * 0.018),
    );
  }

  @override
  bool shouldRepaint(covariant _HexShieldPainter oldDelegate) =>
      fillColor != oldDelegate.fillColor ||
      shadeColor != oldDelegate.shadeColor ||
      borderColor != oldDelegate.borderColor;
}
