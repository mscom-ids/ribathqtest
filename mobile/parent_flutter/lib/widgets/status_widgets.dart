import 'package:flutter/material.dart';

class AppColors {
  static const emeraldDark = Color(0xFF166138);
  static const emerald = Color(0xFF218A50);
  static const emeraldSoft = Color(0xFFE8F6ED);
  static const richBrown = Color(0xFF4A071E);
  static const richBrownSoft = Color(0xFFF8E9ED);
  static const wineDeep = Color(0xFF4A071E);
  static const wine = Color(0xFF7B1F40);
  static const wineMid = Color(0xFF9E4761);
  static const wineSoft = Color(0xFFF8E9ED);
  static const winePale = Color(0xFFFFF7F5);
  static const gold = Color(0xFFC99A32);
  static const surface = Color(0xFFFCF8F9);
  static const border = Color(0xFFE8D5DC);
  static const textPrimary = Color(0xFF29151D);
  static const textMuted = Color(0xFF735660);
  static const danger = Color(0xFFB3263E);
  static const dangerSoft = Color(0xFFFCE5EA);

  static const heroGradient = LinearGradient(
    colors: [
      Color(0xFF3A071B),
      Color(0xFF7B1F40),
    ],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );

  static const burgundyGradient = LinearGradient(
    colors: [
      Color(0xFF3A071B),
      Color(0xFF7B1F40),
    ],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );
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
    if (!isOffline && !isSyncing && error == null && lastSyncedAt == null) {
      return const SizedBox.shrink();
    }

    Color bg = AppColors.emeraldSoft;
    Color fg = AppColors.emerald;
    IconData icon = Icons.bolt_rounded;
    String text = 'Loaded instantly';

    if (isOffline) {
      bg = const Color(0xFFFFF4E5);
      fg = const Color(0xFF8A4B00);
      icon = Icons.cloud_off_rounded;
      text = 'Offline mode • Showing saved data';
    } else if (isSyncing) {
      bg = AppColors.wineSoft;
      fg = AppColors.wineDeep;
      icon = Icons.sync_rounded;
      text = 'Refreshing latest updates...';
    } else if (error != null) {
      bg = AppColors.dangerSoft;
      fg = AppColors.danger;
      icon = Icons.info_outline_rounded;
      text = error!;
    } else if (lastSyncedAt != null) {
      final hh = lastSyncedAt!.hour.toString().padLeft(2, '0');
      final mm = lastSyncedAt!.minute.toString().padLeft(2, '0');
      text = 'Synced at $hh:$mm • Instant offline cache ready';
    }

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
