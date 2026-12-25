import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../theme/app_theme.dart';

class SettingsScreen extends StatefulWidget {
  final MobileSession? session;
  final VoidCallback onSignedOut;

  const SettingsScreen({
    super.key,
    required this.session,
    required this.onSignedOut,
  });

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _urlCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    ApiService.getApiUrl().then((v) {
      if (mounted) _urlCtrl.text = v;
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.session;
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 110),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('My Card & Settings', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              gradient: const LinearGradient(colors: [Color(0xFF1E3A8A), Color(0xFF2563EB)]),
              borderRadius: BorderRadius.circular(24),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'VIMS DIGITAL VISITING CARD',
                  style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFF93C5FD)),
                ),
                const SizedBox(height: 6),
                Text(
                  s?.name ?? 'Not signed in yet',
                  style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Colors.white),
                ),
                Text(
                  s != null ? '${s.designation} · ${s.company}' : 'Scan Event QR to create your card',
                  style: TextStyle(fontSize: 13, color: Colors.white.withOpacity(0.85)),
                ),
                if (s != null && s.email.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Text('✉️  ${s.email}', style: const TextStyle(color: Colors.white)),
                ],
                if (s != null && s.phone.isNotEmpty)
                  Text('📞  ${s.phone}', style: const TextStyle(color: Colors.white)),
                if (s != null && s.city.isNotEmpty)
                  Text('📍  ${s.city}', style: const TextStyle(color: Colors.white)),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: AppColors.card, borderRadius: BorderRadius.circular(20)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Rust Backend API URL', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                const Text(
                  'Set your Rust Axum server or Cloudflare Tunnel URL.',
                  style: TextStyle(fontSize: 12, color: AppColors.textMuted),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _urlCtrl,
                  decoration: InputDecoration(
                    hintText: 'https://.../api/v1',
                    filled: true,
                    fillColor: AppColors.bg,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
                const SizedBox(height: 10),
                ElevatedButton(
                  onPressed: () async {
                    await ApiService.setApiUrl(_urlCtrl.text);
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('Rust Backend URL saved!')),
                      );
                    }
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.primary,
                    shape: const StadiumBorder(),
                    padding: const EdgeInsets.symmetric(vertical: 13),
                  ),
                  child: const Text('Save Server URL', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ),
          if (s != null) ...[
            const SizedBox(height: 16),
            OutlinedButton(
              onPressed: () async {
                await ApiService.clearSession();
                widget.onSignedOut();
              },
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.coral,
                side: const BorderSide(color: AppColors.coralBorder),
                backgroundColor: AppColors.coralSoft,
                shape: const StadiumBorder(),
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
              child: const Text('Sign Out of Event', style: TextStyle(fontWeight: FontWeight.w800)),
            ),
          ],
        ],
      ),
    );
  }
}
