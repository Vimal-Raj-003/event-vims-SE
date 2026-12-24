import 'package:flutter/material.dart';
import 'screens/home_screen.dart';
import 'screens/network_screen.dart';
import 'screens/scan_screen.dart';
import 'screens/settings_screen.dart';
import 'services/api_service.dart';
import 'theme/app_theme.dart';

void main() {
  runApp(const VimsEventsApp());
}

class VimsEventsApp extends StatelessWidget {
  const VimsEventsApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'VIMS Events',
      debugShowCheckedModeBanner: false,
      theme: buildAppTheme(),
      home: const _MainShell(),
    );
  }
}

class _MainShell extends StatefulWidget {
  const _MainShell();

  @override
  State<_MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<_MainShell> {
  static const _defaultEventId = 'cmy1cvwfh0002v7xgwk0x20tp';
  static const _defaultEventName = 'VIMS Demo Summit 2026';

  int _tab = 0;
  MobileSession? _session;

  @override
  void initState() {
    super.initState();
    ApiService.getSession().then((s) {
      if (mounted) setState(() => _session = s);
    });
  }

  @override
  Widget build(BuildContext context) {
    final eventId = _session?.eventId ?? _defaultEventId;
    final eventName = _session?.eventName ?? _defaultEventName;

    final pages = [
      HomeScreen(
        session: _session,
        onGoScan: () => setState(() => _tab = 2),
        onGoNetwork: () => setState(() => _tab = 1),
        onGoSettings: () => setState(() => _tab = 3),
      ),
      NetworkScreen(eventId: eventId, eventName: eventName),
      ScanScreen(
        defaultEventId: eventId,
        defaultEventName: eventName,
        onOnboardComplete: (s) => setState(() {
          _session = s;
          _tab = 0;
        }),
      ),
      SettingsScreen(
        session: _session,
        onSignedOut: () => setState(() {
          _session = null;
          _tab = 0;
        }),
      ),
    ];

    return Scaffold(
      backgroundColor: const Color(0xFFE8F0FE),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 430),
          child: Scaffold(
            body: SafeArea(child: pages[_tab]),
            bottomNavigationBar: Container(
              decoration: const BoxDecoration(
                color: AppColors.card,
                border: Border(top: BorderSide(color: AppColors.border)),
              ),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              child: SafeArea(
                top: false,
                child: Row(
                  children: [
                    _navBtn(0, Icons.home_rounded, 'Home'),
                    _navBtn(1, Icons.groups_rounded, 'Network'),
                    _navBtn(2, Icons.qr_code_scanner_rounded, 'Scan'),
                    _navBtn(3, Icons.settings_rounded, 'Settings'),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _navBtn(int idx, IconData icon, String label) {
    final active = _tab == idx;
    return Expanded(
      child: InkWell(
        onTap: () => setState(() => _tab = idx),
        borderRadius: BorderRadius.circular(16),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: BoxDecoration(
            color: active ? AppColors.primarySoft : Colors.transparent,
            borderRadius: BorderRadius.circular(16),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 22, color: active ? AppColors.primary : AppColors.textMuted),
              const SizedBox(height: 2),
              Text(
                label,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: active ? AppColors.primary : AppColors.textMuted,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
