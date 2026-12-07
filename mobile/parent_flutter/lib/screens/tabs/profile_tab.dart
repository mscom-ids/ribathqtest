import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../services/api_client.dart';
import '../../services/parent_repository.dart';
import '../../services/push_notification_service.dart';
import '../../services/realtime_service.dart';
import '../../widgets/badge_widgets.dart';
import '../../widgets/status_widgets.dart';

class ProfileScreen extends StatelessWidget {
  final ParentRepository repository;
  final ApiClient apiClient;
  final PushNotificationService pushService;
  final RealtimeService realtimeService;
  final VoidCallback onSignedOut;

  const ProfileScreen({
    super.key,
    required this.repository,
    required this.apiClient,
    required this.pushService,
    required this.realtimeService,
    required this.onSignedOut,
  });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.surface,
      appBar: AppBar(
        backgroundColor: AppColors.wineDeep,
        surfaceTintColor: AppColors.wineDeep,
        elevation: 0,
        leading: IconButton(
          onPressed: () => Navigator.of(context).maybePop(),
          icon: const Icon(Icons.grid_view_rounded, color: Colors.white),
          tooltip: 'Back to portal',
        ),
        title: const Text('Profile', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 17)),
        actions: [
          IconButton(
            onPressed: () {},
            icon: Icon(Icons.more_horiz_rounded, color: Colors.white),
          ),
        ],
      ),
      body: AnimatedBuilder(
        animation: repository,
        builder: (context, _) => ProfileTab(
          repository: repository,
          apiClient: apiClient,
          pushService: pushService,
          realtimeService: realtimeService,
          onSignedOut: () {
            if (Navigator.of(context).canPop()) {
              Navigator.of(context).pop();
            }
            onSignedOut();
          },
        ),
      ),
    );
  }
}

class ProfileTab extends StatefulWidget {
  final ParentRepository repository;
  final ApiClient apiClient;
  final PushNotificationService pushService;
  final RealtimeService realtimeService;
  final VoidCallback onSignedOut;

  const ProfileTab({
    super.key,
    required this.repository,
    required this.apiClient,
    required this.pushService,
    required this.realtimeService,
    required this.onSignedOut,
  });

  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  HealthPingResult? _pingResult;
  String? _pingError;
  bool _pinging = false;

  Future<void> _runLatencyPing() async {
    setState(() {
      _pinging = true;
      _pingError = null;
    });
    try {
      final result = await widget.apiClient.pingHealth();
      setState(() => _pingResult = result);
    } catch (e) {
      setState(() => _pingError = e.toString());
    } finally {
      if (mounted) setState(() => _pinging = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final profile = widget.repository.profileData;
    final child = widget.repository.activeChild;
    final isHafiz = profile?.isHafiz ?? child?.isHafiz ?? false;
    final displayName = profile?.name ?? child?.name ?? '—';
    final displayAdmNo = profile?.admNo ?? child?.admNo ?? '—';
    final photoUrl = profile?.photoUrl ?? child?.photoUrl;

    return RefreshIndicator(
      onRefresh: widget.repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          Container(
            padding: const EdgeInsets.fromLTRB(20, 22, 20, 24),
            decoration: BoxDecoration(
              gradient: AppColors.heroGradient,
              borderRadius: BorderRadius.circular(32),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x332F0918),
                  blurRadius: 16,
                  offset: Offset(0, 8),
                ),
              ],
            ),
            child: Column(
              children: [
                StudentAvatar(
                  name: displayName,
                  photoUrl: photoUrl,
                  apiBaseUrl: widget.apiClient.baseUrl,
                  size: 136,
                  backgroundColor: Colors.white.withValues(alpha: .18),
                  foregroundColor: Colors.white,
                  borderColor: Colors.white.withValues(alpha: 0.45),
                  borderWidth: 3,
                ),
                const SizedBox(height: 16),
                Text(
                  displayName,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 25, height: 1.1, fontWeight: FontWeight.w900, color: Colors.white),
                ),
                const SizedBox(height: 8),
                Text(
                  'Admission Number: $displayAdmNo',
                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: Color(0xFFF3DCDF)),
                ),
                const SizedBox(height: 16),
                _ProfilePill(
                  text: 'Class: ${profile?.standard ?? child?.standard ?? profile?.hifzStandard ?? '—'}',
                ),
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: _ProfilePill(
                    text: 'Academic Year: ${profile?.batchYear ?? '—'}',
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          StudentBadgesSection(
            badges: widget.repository.badgesData,
            isSyncing: widget.repository.isPrefetchingSecondary,
          ),
          const SizedBox(height: 14),
          SectionCard(
            title: 'Student Profile',
            child: Column(
              children: [
                _InfoRow('Name', displayName),
                _InfoRow('Admission No', displayAdmNo),
                _InfoRow('Class (Academic)',
                    profile?.standard ?? child?.standard ?? '—'),
                _InfoRow('Hifz Class',
                    profile?.hifzStandard ?? child?.hifzStandard ?? '—'),
                _InfoRow('Hifz Stage',
                    isHafiz ? 'Hafiz (Revision)' : 'Memorizing'),
                _InfoRow('Admitted Date',
                    profile?.formattedAdmissionDate ?? '—'),
                _InfoRow('Batch Year', profile?.batchYear ?? '—'),
                _InfoRow('Date of Birth', profile?.formattedDob ?? '—'),
                _InfoRow('Hifz Mentor', profile?.hifzMentor ?? '—'),
                _InfoRow('School Mentor', profile?.schoolMentor ?? '—'),
                _InfoRow('Madrasa Mentor', profile?.madrasaMentor ?? '—'),
              ],
            ),
          ),
          const SizedBox(height: 14),
          SectionCard(
            title: 'Address',
            child: Column(
              children: [
                _AddressRow(
                  icon: Icons.home_outlined,
                  label: 'Address',
                  value: profile?.address ?? '—',
                ),
                const Divider(height: 18),
                _AddressRow(
                  icon: Icons.location_on_outlined,
                  label: 'City',
                  value: profile?.formattedCity ?? '—',
                ),
                const Divider(height: 18),
                _AddressRow(
                  icon: Icons.location_on_outlined,
                  label: 'District',
                  value: profile?.district ?? '—',
                ),
                const Divider(height: 18),
                _AddressRow(
                  icon: Icons.location_on_outlined,
                  label: 'State',
                  value: profile?.state ?? '—',
                ),
                if (profile?.pincode != null &&
                    profile!.pincode!.isNotEmpty) ...[
                  const Divider(height: 18),
                  _AddressRow(
                    icon: Icons.markunread_mailbox_outlined,
                    label: 'Pincode',
                    value: profile.pincode!,
                  ),
                ],
              ],
            ),
          ),
          if (!kReleaseMode) ...[
            const SizedBox(height: 14),
            SectionCard(
              title: 'Speed, Offline Cache & FCM Alerts',
              trailing: IconButton(
                onPressed: _pinging ? null : _runLatencyPing,
                icon: _pinging
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.speed_rounded),
                tooltip: 'Test Server Latency',
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _InfoRow('Backend Endpoint', widget.apiClient.baseUrl),
                  ValueListenableBuilder<String>(
                    valueListenable: widget.realtimeService.connectionStatus,
                    builder: (_, status, __) => _InfoRow(
                      'Real-Time Live Sync',
                      status,
                    ),
                  ),
                  _InfoRow(
                    'Push Alerts (FCM)',
                    widget.pushService.statusMessage,
                  ),
                  ValueListenableBuilder<String?>(
                    valueListenable: widget.pushService.currentToken,
                    builder: (_, token, __) => _InfoRow(
                      'Device Push Token',
                      token == null || token.isEmpty
                          ? 'Not registered yet'
                          : '...${token.substring(token.length > 12 ? token.length - 12 : 0)}',
                    ),
                  ),
                  if (_pingResult != null) ...[
                    const Divider(height: 20),
                    _InfoRow('Total App <-> Server RTT',
                        '${_pingResult!.clientRoundTripMs} ms'),
                    _InfoRow('Server <-> Postgres Latency',
                        '${_pingResult!.dbLatencyMs ?? '-'} ms'),
                    _InfoRow(
                      'Server FCM Ready',
                      _pingResult!.fcmConfigured
                          ? 'Configured'
                          : 'Pending key (${_pingResult!.fcmReason ?? ''})',
                    ),
                  ],
                  if (_pingError != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      _pingError!,
                      style: const TextStyle(
                        color: Color(0xFF9E1F28),
                        fontSize: 12,
                      ),
                    ),
                  ],
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: _pinging ? null : _runLatencyPing,
                    icon: const Icon(Icons.network_ping_rounded),
                    label: const Text('Measure Live Latency'),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 18),
          OutlinedButton.icon(
            onPressed: () async {
              await widget.repository.signOut();
              widget.onSignedOut();
            },
            style: OutlinedButton.styleFrom(
              foregroundColor: const Color(0xFFB3261E),
              side: const BorderSide(color: Color(0xFFE5B5B2)),
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
              ),
            ),
            icon: const Icon(Icons.logout_rounded),
            label: const Text(
              'Sign Out & Clear Offline Cache',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}

class _ProfilePill extends StatelessWidget {
  final String text;

  const _ProfilePill({required this.text});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 11),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        text,
        textAlign: TextAlign.center,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(
          color: AppColors.wineDeep,
          fontSize: 13,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }
}

class _AddressRow extends StatelessWidget {
  final IconData icon;
  final String label;
  final String value;

  const _AddressRow({
    required this.icon,
    required this.label,
    required this.value,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Container(
          width: 38,
          height: 38,
          decoration: const BoxDecoration(
            color: AppColors.wineSoft,
            shape: BoxShape.circle,
          ),
          child: Icon(
            icon,
            size: 19,
            color: AppColors.wine,
          ),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textMuted,
                  fontWeight: FontWeight.w500,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                value,
                style: const TextStyle(
                  fontSize: 14,
                  color: AppColors.textPrimary,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _InfoRow extends StatelessWidget {
  final String label;
  final String value;
  const _InfoRow(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 135,
            child: Text(
              label,
              style: const TextStyle(
                fontSize: 12.5,
                color: AppColors.textMuted,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.textPrimary,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
