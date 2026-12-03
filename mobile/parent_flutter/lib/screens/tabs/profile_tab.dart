import 'package:flutter/material.dart';

import '../../services/api_client.dart';
import '../../services/parent_repository.dart';
import '../../services/push_notification_service.dart';
import '../../widgets/status_widgets.dart';

class ProfileTab extends StatefulWidget {
  final ParentRepository repository;
  final ApiClient apiClient;
  final PushNotificationService pushService;
  final VoidCallback onSignedOut;

  const ProfileTab({
    super.key,
    required this.repository,
    required this.apiClient,
    required this.pushService,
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

    return RefreshIndicator(
      onRefresh: widget.repository.refreshInBackground,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          SectionCard(
            title: 'Student Profile',
            child: Column(
              children: [
                _InfoRow('Name', profile?.name ?? child?.name ?? '—'),
                _InfoRow('Admission No', profile?.admNo ?? child?.admNo ?? '—'),
                _InfoRow('Standard', profile?.standard ?? child?.standard ?? '—'),
                _InfoRow('Hifz Standard',
                    profile?.hifzStandard ?? child?.hifzStandard ?? '—'),
                _InfoRow('Batch Year', profile?.batchYear ?? '—'),
                _InfoRow('Date of Birth', profile?.dob ?? '—'),
                _InfoRow('Hifz Mentor', profile?.hifzMentor ?? '—'),
                _InfoRow('School Mentor', profile?.schoolMentor ?? '—'),
                _InfoRow('Madrasa Mentor', profile?.madrasaMentor ?? '—'),
              ],
            ),
          ),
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
