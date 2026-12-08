import 'package:flutter/material.dart';

class AppColors {
  static const emeraldDark = Color(0xFF166534);
  static const emerald = Color(0xFF218A50);
  static const emeraldSoft = Color(0xFFE8F6ED);
  static const richBrown = Color(0xFF1E3A8A);
  static const richBrownSoft = Color(0xFFE0E7FF);
  static const wineDeep = Color(0xFF1E3A8A);
  static const wine = Color(0xFF2563EB);
  static const wineMid = Color(0xFF3B82F6);
  static const wineSoft = Color(0xFFEFF6FF);
  static const winePale = Color(0xFFFFFFFF);
  static const gold = Color(0xFFD97706);
  static const surface = Color(0xFFF4F7FC);
  static const border = Color(0xFFE2E8F0);
  static const textPrimary = Color(0xFF0F172A);
  static const textMuted = Color(0xFF64748B);
  static const danger = Color(0xFFDC2626);
  static const dangerSoft = Color(0xFFFEE2E2);

  static const heroGradient = LinearGradient(
    colors: [
      Color(0xFF1E3A8A),
      Color(0xFF2563EB),
      Color(0xFF4F46E5),
    ],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );

  static const burgundyGradient = LinearGradient(
    colors: [
      Color(0xFF1E3A8A),
      Color(0xFF2563EB),
    ],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );
}

class GradeVisualStyle {
  final Color bg;
  final Color fg;
  final Color border;
  final bool isFail;
  final bool isHonour;

  const GradeVisualStyle({
    required this.bg,
    required this.fg,
    required this.border,
    this.isFail = false,
    this.isHonour = false,
  });

  static GradeVisualStyle resolve(String? rawGrade) {
    final g = (rawGrade ?? '').trim().toUpperCase();
    switch (g) {
      case 'F':
      case 'FAIL':
      case 'NO GRADE':
        return const GradeVisualStyle(
          bg: Color(0xFFFEE2E2),
          fg: Color(0xFFDC2626),
          border: Color(0xFFFCA5A5),
          isFail: true,
        );
      case 'A++':
      case 'O':
        return const GradeVisualStyle(
          bg: Color(0xFFFEF3C7),
          fg: Color(0xFFB45309),
          border: Color(0xFFF59E0B),
          isHonour: true,
        );
      case 'A+':
        return const GradeVisualStyle(
          bg: Color(0xFFE0E7FF),
          fg: Color(0xFF3730A3),
          border: Color(0xFF818CF8),
          isHonour: true,
        );
      case 'A':
        return const GradeVisualStyle(
          bg: Color(0xFFDCFCE7),
          fg: Color(0xFF15803D),
          border: Color(0xFF4ADE80),
        );
      case 'B+':
        return const GradeVisualStyle(
          bg: Color(0xFFCCFBF1),
          fg: Color(0xFF0F766E),
          border: Color(0xFF2DD4BF),
        );
      case 'B':
        return const GradeVisualStyle(
          bg: Color(0xFFDBEAFE),
          fg: Color(0xFF1D4ED8),
          border: Color(0xFF60A5FA),
        );
      case 'C+':
        return const GradeVisualStyle(
          bg: Color(0xFFF3E8FF),
          fg: Color(0xFF7E22CE),
          border: Color(0xFFC084FC),
        );
      case 'C':
        return const GradeVisualStyle(
          bg: Color(0xFFFFEDD5),
          fg: Color(0xFFC2410C),
          border: Color(0xFFFB923C),
        );
      case 'D+':
      case 'D':
      case 'P':
        return const GradeVisualStyle(
          bg: Color(0xFFFEF9C3),
          fg: Color(0xFFA16207),
          border: Color(0xFFFACC15),
        );
      default:
        return const GradeVisualStyle(
          bg: Color(0xFFF1F5F9),
          fg: Color(0xFF475569),
          border: Color(0xFFCBD5E1),
        );
    }
  }
}

class SyncStatusStrip extends StatelessWidget {
  final bool isOffline;
  final bool isSyncing;
  final DateTime? lastSyncedAt;
  final String? error;
  final VoidCallback onRetry;

  const SyncStatusStrip({
    super.key,
    required this.isOffline,
    required this.isSyncing,
    required this.lastSyncedAt,
    required this.error,
    required this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    if (!isOffline && error == null) {
      return const SizedBox.shrink();
    }

    final Color bg = isOffline ? const Color(0xFFFFF7ED) : AppColors.dangerSoft;
    final Color fg = isOffline ? const Color(0xFF9A3412) : AppColors.danger;
    final IconData icon =
        isOffline ? Icons.cloud_off_rounded : Icons.info_outline_rounded;
    final String text =
        isOffline ? 'No internet • Showing saved records' : error!;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      color: bg,
      child: Row(
        children: [
          Icon(icon, size: 16, color: fg),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: TextStyle(
                color: fg,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
          if (!isSyncing)
            InkWell(
              onTap: onRetry,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                child: Text(
                  'Refresh',
                  style: TextStyle(
                    color: fg,
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    decoration: TextDecoration.underline,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class MetricTile extends StatelessWidget {
  final String label;
  final String value;
  final String? subtitle;
  final IconData icon;
  final Color? accent;

  const MetricTile({
    super.key,
    required this.label,
    required this.value,
    this.subtitle,
    required this.icon,
    this.accent,
  });

  @override
  Widget build(BuildContext context) {
    final color = accent ?? AppColors.wine;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(7),
                decoration: BoxDecoration(
                  color: color.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(icon, size: 18, color: color),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  label,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: AppColors.textMuted,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            value,
            style: const TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w800,
              color: AppColors.textPrimary,
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          if (subtitle != null && subtitle!.isNotEmpty) ...[
            const SizedBox(height: 3),
            Flexible(
              child: Text(
                subtitle!,
                style: const TextStyle(
                  fontSize: 11.5,
                  color: AppColors.textMuted,
                ),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class SectionCard extends StatelessWidget {
  final String title;
  final Widget? trailing;
  final Widget child;

  const SectionCard({
    super.key,
    required this.title,
    this.trailing,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                    color: AppColors.textPrimary,
                  ),
                ),
              ),
              if (trailing != null) trailing!,
            ],
          ),
          const SizedBox(height: 12),
          child,
        ],
      ),
    );
  }
}

class EmptySectionCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;

  const EmptySectionCard({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 28),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          Icon(icon, size: 36, color: AppColors.textMuted),
          const SizedBox(height: 10),
          Text(
            title,
            style: const TextStyle(
              fontWeight: FontWeight.w700,
              fontSize: 15,
              color: AppColors.textPrimary,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            subtitle,
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 12.5,
              color: AppColors.textMuted,
            ),
          ),
        ],
      ),
    );
  }
}

String? resolveMediaUrl(String? rawUrl, String apiBaseUrl) {
  final cleaned = rawUrl?.trim() ?? '';
  if (cleaned.isEmpty || cleaned.toLowerCase() == 'null') return null;
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    return cleaned;
  }
  final base = apiBaseUrl.trim();
  final origin = base.endsWith('/api')
      ? base.substring(0, base.length - 4)
      : base.replaceAll(RegExp(r'/+$'), '');
  if (cleaned.startsWith('/')) {
    return '$origin$cleaned';
  }
  return '$origin/$cleaned';
}

class StudentAvatar extends StatelessWidget {
  final String name;
  final String? photoUrl;
  final String apiBaseUrl;
  final double size;
  final Color backgroundColor;
  final Color foregroundColor;
  final Color? borderColor;
  final double borderWidth;

  const StudentAvatar({
    super.key,
    required this.name,
    this.photoUrl,
    required this.apiBaseUrl,
    this.size = 48,
    this.backgroundColor = AppColors.wineSoft,
    this.foregroundColor = AppColors.wineDeep,
    this.borderColor,
    this.borderWidth = 0,
  });

  @override
  Widget build(BuildContext context) {
    final resolved = resolveMediaUrl(photoUrl, apiBaseUrl);
    final initial = name.trim().isNotEmpty ? name.trim()[0].toUpperCase() : 'S';

    Widget fallback() => Center(
          child: Text(
            initial,
            style: TextStyle(
              color: foregroundColor,
              fontSize: size * 0.42,
              fontWeight: FontWeight.w800,
            ),
          ),
        );

    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: backgroundColor,
        border: borderColor != null && borderWidth > 0
            ? Border.all(color: borderColor!, width: borderWidth)
            : null,
      ),
      clipBehavior: Clip.antiAlias,
      child: resolved == null
          ? fallback()
          : Image.network(
              resolved,
              width: size,
              height: size,
              fit: BoxFit.cover,
              errorBuilder: (_, __, ___) => fallback(),
              loadingBuilder: (context, child, progress) {
                if (progress == null) return child;
                return fallback();
              },
            ),
    );
  }
}
