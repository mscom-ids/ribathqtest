import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../models/parent_models.dart';
import '../services/api_client.dart';
import '../services/parent_repository.dart';
import '../services/push_notification_service.dart';
import '../widgets/status_widgets.dart';

class LoginScreen extends StatefulWidget {
  final ApiClient apiClient;
  final ParentRepository repository;
  final PushNotificationService pushService;
  final VoidCallback onSignedIn;

  const LoginScreen({
    super.key,
    required this.apiClient,
    required this.repository,
    required this.pushService,
    required this.onSignedIn,
  });

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  bool _isGuardianMode = false;
  bool _isLoading = false;
  bool _obscurePassword = true;
  bool _showServerSettings = false;
  String? _error;

  final _admController = TextEditingController();
  final _dobController = TextEditingController();
  final _usernameController = TextEditingController();
  final _passwordController = TextEditingController();
  late final TextEditingController _serverUrlController;

  @override
  void initState() {
    super.initState();
    _serverUrlController = TextEditingController(
      text: widget.apiClient.customBaseUrl ?? widget.apiClient.baseUrl,
    );
  }

  @override
  void dispose() {
    _admController.dispose();
    _dobController.dispose();
    _usernameController.dispose();
    _passwordController.dispose();
    _serverUrlController.dispose();
    super.dispose();
  }

  Future<void> _pickDob() async {
    final now = DateTime.now();
    final initial = DateTime(now.year - 13, 1, 1);
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(1995, 1, 1),
      lastDate: now,
    );
    if (picked != null) {
      _dobController.text = DateFormat('dd/MM/yyyy').format(picked);
    }
  }

  Future<void> _submit() async {
    FocusScope.of(context).unfocus();
    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      if (!kReleaseMode) {
        final serverUrl = _serverUrlController.text.trim();
        if (serverUrl.isNotEmpty && serverUrl != widget.apiClient.baseUrl) {
          await widget.apiClient.setCustomBaseUrl(serverUrl);
        }
      }

      final pushToken = widget.pushService.currentToken.value;
      Map<String, dynamic> response;

      if (_isGuardianMode) {
        final username = _usernameController.text.trim();
        final password = _passwordController.text;
        if (username.isEmpty || password.isEmpty) {
          throw const ApiException('Enter both guardian username and password.');
        }
        response = await widget.apiClient.loginGuardian(
          username: username,
          password: password,
          pushToken: pushToken,
        );
      } else {
        final adm = _admController.text.trim().toUpperCase();
        final dob = _dobController.text.trim();
        if (adm.isEmpty || dob.isEmpty) {
          throw const ApiException(
              'Enter student Admission No and Date of Birth.');
        }
        response = await widget.apiClient.loginStudent(
          admissionNo: adm,
          dob: dob,
          pushToken: pushToken,
        );
      }

      final rawChildren = (response['students'] as List<dynamic>?) ?? const [];
      final children = rawChildren
          .whereType<Map<String, dynamic>>()
          .map(ChildSummary.fromJson)
          .toList();

      await widget.repository.seedChildrenFromLogin(children);
      if (pushToken != null && pushToken.isNotEmpty) {
        await widget.apiClient.registerDevicePushToken(pushToken);
      }

      widget.onSignedIn();
      // Start initial sync without blocking screen transition
      widget.repository.openInstantAndSync();
    } catch (e) {
      setState(() {
        _error = e.toString();
      });
    } finally {
      if (mounted) {
        setState(() => _isLoading = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.surface,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.all(22),
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [AppColors.emeraldDark, AppColors.emerald],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      ),
                      borderRadius: BorderRadius.circular(22),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Container(
                              width: 50,
                              height: 50,
                              padding: const EdgeInsets.all(4),
                              decoration: BoxDecoration(
                                color: const Color(0xFFF7F7F7),
                                borderRadius: BorderRadius.circular(14),
                              ),
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(10),
                                child: Image.asset(
                                  'assets/images/ribath_logo.png',
                                  fit: BoxFit.contain,
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            const Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Ribathul Quran',
                                    style: TextStyle(
                                      color: Colors.white,
                                      fontSize: 21,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                  Text(
                                    'Parent Portal • Instant & Offline',
                                    style: TextStyle(
                                      color: Color(0xFFD6EDE7),
                                      fontSize: 12.5,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        const Wrap(
                          spacing: 8,
                          runSpacing: 6,
                          children: [
                            _BadgeChip(label: '0ms Offline Open'),
                            _BadgeChip(label: 'FCM Live Alerts'),
                            _BadgeChip(label: 'Leave & Results'),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 18),
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        SegmentedButton<bool>(
                          segments: const [
                            ButtonSegment<bool>(
                              value: false,
                              icon: Icon(Icons.badge_outlined, size: 18),
                              label: Text('Student Login'),
                            ),
                            ButtonSegment<bool>(
                              value: true,
                              icon: Icon(Icons.family_restroom_rounded, size: 18),
                              label: Text('Guardian'),
                            ),
                          ],
                          selected: {_isGuardianMode},
                          onSelectionChanged: (sel) {
                            setState(() {
                              _isGuardianMode = sel.first;
                              _error = null;
                            });
                          },
                        ),
                        const SizedBox(height: 18),
                        if (!_isGuardianMode) ...[
                          TextField(
                            controller: _admController,
                            textCapitalization: TextCapitalization.characters,
                            textInputAction: TextInputAction.next,
                            decoration: const InputDecoration(
                              labelText: 'Admission Number',
                              hintText: 'e.g. R101',
                              prefixIcon: Icon(Icons.tag_rounded),
                              border: OutlineInputBorder(),
                            ),
                          ),
                          const SizedBox(height: 14),
                          TextField(
                            controller: _dobController,
                            keyboardType: TextInputType.datetime,
                            onSubmitted: (_) => _submit(),
                            decoration: InputDecoration(
                              labelText: 'Date of Birth (DD/MM/YYYY)',
                              hintText: 'e.g. 15/08/2011',
                              prefixIcon: const Icon(Icons.cake_outlined),
                              suffixIcon: IconButton(
                                onPressed: _pickDob,
                                icon: const Icon(Icons.calendar_month_rounded),
                                tooltip: 'Pick Date',
                              ),
                              border: const OutlineInputBorder(),
                            ),
                          ),
                        ] else ...[
                          TextField(
                            controller: _usernameController,
                            textInputAction: TextInputAction.next,
                            decoration: const InputDecoration(
                              labelText: 'Guardian Username',
                              prefixIcon: Icon(Icons.person_outline_rounded),
                              border: OutlineInputBorder(),
                            ),
                          ),
                          const SizedBox(height: 14),
                          TextField(
                            controller: _passwordController,
                            obscureText: _obscurePassword,
                            onSubmitted: (_) => _submit(),
                            decoration: InputDecoration(
                              labelText: 'Password',
                              prefixIcon: const Icon(Icons.lock_outline_rounded),
                              suffixIcon: IconButton(
                                onPressed: () => setState(
                                    () => _obscurePassword = !_obscurePassword),
                                icon: Icon(_obscurePassword
                                    ? Icons.visibility_outlined
                                    : Icons.visibility_off_outlined),
                              ),
                              border: const OutlineInputBorder(),
                            ),
                          ),
                        ],
                        if (_error != null) ...[
                          const SizedBox(height: 14),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFEBEE),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Text(
                              _error!,
                              style: const TextStyle(
                                color: Color(0xFF9E1F28),
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(height: 18),
                        FilledButton(
                          onPressed: _isLoading ? null : _submit,
                          style: FilledButton.styleFrom(
                            backgroundColor: AppColors.emeraldDark,
                            padding: const EdgeInsets.symmetric(vertical: 15),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                          child: _isLoading
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2.2,
                                    color: Colors.white,
                                  ),
                                )
                              : const Text(
                                  'Sign In',
                                  style: TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                        ),
                        if (!kReleaseMode) ...[
                          const SizedBox(height: 10),
                          TextButton.icon(
                            onPressed: () => setState(
                                () => _showServerSettings = !_showServerSettings),
                            icon: const Icon(Icons.dns_outlined, size: 17),
                            label: Text(
                              _showServerSettings
                                  ? 'Hide Server URL'
                                  : 'Server URL Settings',
                              style: const TextStyle(fontSize: 12.5),
                            ),
                          ),
                          if (_showServerSettings) ...[
                            const SizedBox(height: 8),
                            TextField(
                              controller: _serverUrlController,
                              keyboardType: TextInputType.url,
                              decoration: const InputDecoration(
                                labelText: 'Backend API Base URL',
                                hintText: 'https://api.ribathulquran.in/api',
                                border: OutlineInputBorder(),
                                isDense: true,
                              ),
                            ),
                          ],
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _BadgeChip extends StatelessWidget {
  final String label;
  const _BadgeChip({required this.label});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: const TextStyle(
          color: Colors.white,
          fontSize: 11,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
