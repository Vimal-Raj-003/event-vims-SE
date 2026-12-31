import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/flip_business_card.dart';
import '../../core/vims_flash_cards.dart';
import '../../core/vims_pages.dart';
import '../../core/vims_popups.dart';
import '../../core/vims_sonner.dart';
import '../../core/vims_theme.dart';

/// Clean Executive Business Card View — Front (Info, NO QR) · Flip (QR) · Download & Share (No Settings Clutter)
class AttendeeProfileView extends StatefulWidget {
  final AttendeeProfile? profile;
  final bool isDark;
  final String themeModePref;
  final ValueChanged<bool> onToggleDark;
  final ValueChanged<String>? onSetThemeMode;
  final VoidCallback? onSwitchPortal;
  final bool hasOrganiserAccount;
  final VoidCallback? onSwitchToOrganiser;
  final VoidCallback? onWantToHostEvent;
  final VoidCallback onProfileUpdated;
  final VoidCallback onLogout;
  final ScrollController? scrollController;

  const AttendeeProfileView({
    super.key,
    required this.profile,
    required this.isDark,
    this.themeModePref = 'dark',
    required this.onToggleDark,
    this.onSetThemeMode,
    this.onSwitchPortal,
    this.hasOrganiserAccount = false,
    this.onSwitchToOrganiser,
    this.onWantToHostEvent,
    required this.onProfileUpdated,
    required this.onLogout,
    this.scrollController,
  });

  @override
  State<AttendeeProfileView> createState() => _AttendeeProfileViewState();
}

class _AttendeeProfileViewState extends State<AttendeeProfileView> {
  final GlobalKey _cardBoundaryKey = GlobalKey();
  CardFinish _finish = CardFinish.navy;
  Uint8List? _avatarBytes;
  bool _downloading = false;
  bool _sharing = false;
  bool _savingPrivacy = false;

  Future<void> _togglePause(AttendeeProfile p, bool val) async {
    if (_savingPrivacy) return;
    setState(() => _savingPrivacy = true);
    try {
      await VimsApiService.updateMe({'isPaused': val});
      widget.onProfileUpdated();
      if (!mounted) return;
      VimsSonner.show(
        context,
        val ? 'Profile hidden from directory' : 'Profile visible in directory',
        tone: val ? SonnerTone.warning : SonnerTone.success,
      );
    } catch (e) {
      if (mounted) {
        VimsSonner.error(context, e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _savingPrivacy = false);
    }
  }

  @override
  void initState() {
    super.initState();
    VimsApiService.loadCardFinish().then((f) {
      if (!mounted) return;
      setState(() {
        if (f == 'ivory') {
          _finish = CardFinish.ivory;
        } else if (f == 'obsidian') {
          _finish = CardFinish.obsidian;
        } else {
          _finish = CardFinish.navy;
        }
      });
    });
    _loadAvatar();
  }

  @override
  void didUpdateWidget(covariant AttendeeProfileView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.profile?.email != widget.profile?.email) {
      _loadAvatar();
    }
  }

  Future<void> _loadAvatar() async {
    final em = widget.profile?.email ?? '';
    if (em.isEmpty) return;
    final bytes = await VimsApiService.loadProfilePhoto(em);
    if (mounted) setState(() => _avatarBytes = bytes);
  }

  void _selectFinish(CardFinish f) {
    setState(() => _finish = f);
    VimsApiService.saveCardFinish(f.name);
  }

  Future<Uint8List?> _captureCardPng() async {
    try {
      final ctx = _cardBoundaryKey.currentContext;
      if (ctx == null) return null;
      final boundary = ctx.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) return null;
      final image = await boundary.toImage(pixelRatio: 3.0);
      final byteData = await image.toByteData(format: ui.ImageByteFormat.png);
      return byteData?.buffer.asUint8List();
    } catch (_) {
      return null;
    }
  }

  String _cardFilename(AttendeeProfile p) {
    final safe = (p.fullName.isNotEmpty ? p.fullName : 'business-card')
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-|-$'), '');
    return 'vims-$safe-card.png';
  }

  String _cardShareText(AttendeeProfile p, String url) {
    final lines = <String>[
      p.fullName,
      if (p.designation.isNotEmpty || p.company.isNotEmpty)
        [p.designation, p.company].where((s) => s.isNotEmpty).join(' · '),
      if (p.phone.isNotEmpty) 'Phone: ${p.phone}',
      if (p.email.isNotEmpty) 'Email: ${p.email}',
      if (p.city.isNotEmpty) 'Location: ${p.city}',
      'Connect with me on VIMS Events: $url',
    ];
    return lines.join('\n');
  }

  Future<void> _handleDownload(AttendeeProfile p) async {
    if (_downloading) return;
    setState(() => _downloading = true);
    try {
      final bytes = await _captureCardPng();
      if (bytes == null) {
        if (!mounted) return;
        VimsSonner.error(context, 'Could not export card image. Please try again.');
        return;
      }
      downloadBytesInBrowser(bytes, _cardFilename(p), 'image/png');
      if (!mounted) return;
      VimsSonner.success(context, 'Business card PNG downloaded!');
    } finally {
      if (mounted) setState(() => _downloading = false);
    }
  }

  Future<void> _handleShare(AttendeeProfile p, String qrUrl) async {
    if (_sharing) return;
    setState(() => _sharing = true);
    try {
      final bytes = await _captureCardPng();
      final text = _cardShareText(p, qrUrl);
      if (bytes != null) {
        final shared = await shareBusinessCardInBrowser(
          pngBytes: bytes,
          filename: _cardFilename(p),
          title: '${p.fullName} — Digital Business Card',
          text: text,
          url: qrUrl,
        );
        if (shared) return;
      }
      if (!mounted) return;
      _openShareAppsSheet(p, qrUrl, text, bytes);
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  void _openShareAppsSheet(
    AttendeeProfile p,
    String qrUrl,
    String text,
    Uint8List? pngBytes,
  ) {
    final encoded = Uri.encodeComponent(text);
    final subject = Uri.encodeComponent('${p.fullName} — Business Card');
    showVimsGlassSheet<void>(
      context: context,
      title: 'Share Business Card',
      builder: (sheetCtx) => Row(
        mainAxisAlignment: MainAxisAlignment.spaceAround,
        children: [
          _shareAppBtn(
            icon: Icons.chat_rounded,
            label: 'WhatsApp',
            color: const Color(0xFF25D366),
            onTap: () {
              Navigator.pop(sheetCtx);
              openExternalUrl('https://wa.me/?text=$encoded');
            },
          ),
          _shareAppBtn(
            icon: Icons.mail_rounded,
            label: 'Email',
            color: VimsColors.royal,
            onTap: () {
              Navigator.pop(sheetCtx);
              openExternalUrl('mailto:?subject=$subject&body=$encoded');
            },
          ),
          _shareAppBtn(
            icon: Icons.copy_rounded,
            label: 'Copy Text',
            color: VimsColors.teal,
            onTap: () {
              Clipboard.setData(ClipboardData(text: text));
              Navigator.pop(sheetCtx);
              VimsSonner.success(context, 'Business card details copied!');
            },
          ),
          _shareAppBtn(
            icon: Icons.download_rounded,
            label: 'Save PNG',
            color: VimsColors.gold,
            onTap: () {
              Navigator.pop(sheetCtx);
              if (pngBytes != null) {
                downloadBytesInBrowser(pngBytes, _cardFilename(p), 'image/png');
              } else {
                _handleDownload(p);
              }
            },
          ),
        ],
      ),
    );
  }

  Widget _shareAppBtn({
    required IconData icon,
    required String label,
    required Color color,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Padding(
        padding: const EdgeInsets.all(6),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 50,
              height: 50,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: color.withValues(alpha: 0.16),
                border: Border.all(color: color.withValues(alpha: 0.45)),
              ),
              child: Icon(icon, color: color, size: 22),
            ),
            const SizedBox(height: 6),
            Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
          ],
        ),
      ),
    );
  }

  void _openEditCardSheet(AttendeeProfile p) {
    pushVimsPage(
      context,
      VimsEditBusinessCardPage(
        profile: p,
        onSaved: () {
          widget.onProfileUpdated();
          _loadAvatar();
        },
      ),
    );
  }

  void _openCardSpotlightPopup(AttendeeProfile p) {
    showGeneralDialog<void>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Close card',
      barrierColor: Colors.black.withValues(alpha: 0.68),
      transitionDuration: const Duration(milliseconds: 300),
      pageBuilder: (ctx, _, __) {
        return Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 400),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
              child: Material(
                color: Colors.transparent,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    GestureDetector(
                      onTap: () => Navigator.of(ctx).pop(),
                      child: Container(
                        width: 36,
                        height: 36,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: VimsColors.midnight.withValues(alpha: 0.88),
                          border: Border.all(
                            color: Colors.white.withValues(alpha: 0.25),
                          ),
                        ),
                        child: const Icon(
                          Icons.close_rounded,
                          size: 19,
                          color: Colors.white,
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    FlipBusinessCard(
                      profile: p,
                      finish: _finish,
                      avatarBytes: _avatarBytes,
                      interactive: true,
                      halfFlipOnTap: true,
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
      transitionBuilder: (ctx, anim, __, child) {
        final fade = CurvedAnimation(parent: anim, curve: Curves.easeOut);
        final scale = Tween<double>(begin: 0.84, end: 1.0).animate(
          CurvedAnimation(parent: anim, curve: Curves.easeOutBack),
        );
        return Stack(
          children: [
            Positioned.fill(
              child: BackdropFilter(
                filter: ui.ImageFilter.blur(
                  sigmaX: 10 * fade.value,
                  sigmaY: 10 * fade.value,
                ),
                child: const SizedBox.expand(),
              ),
            ),
            FadeTransition(
              opacity: fade,
              child: ScaleTransition(scale: scale, child: child),
            ),
          ],
        );
      },
    );
  }

  void _openMyQrPopup(AttendeeProfile p, String qrPayload) {
    showVimsFlashCardPopup<void>(
      context: context,
      badgeLabel: 'MY EVENT QR',
      accentColor: VimsColors.tealLight,
      front: Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(22, 22, 22, 20),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(26),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF0C1D3B), Color(0xFF132C56), Color(0xFF081427)],
          ),
          border: Border.all(color: VimsColors.tealLight.withValues(alpha: 0.48), width: 1.25),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.48),
              blurRadius: 34,
              offset: const Offset(0, 18),
            ),
          ],
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              p.fullName.isNotEmpty ? p.fullName : 'VIMS Member',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 19,
                fontWeight: FontWeight.w800,
              ),
            ),
            if (p.company.isNotEmpty || p.designation.isNotEmpty) ...[
              const SizedBox(height: 3),
              Text(
                [p.designation, p.company].where((s) => s.isNotEmpty).join(' · '),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: VimsColors.sand, fontSize: 12.5, fontWeight: FontWeight.w600),
              ),
            ],
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(22),
                boxShadow: [
                  BoxShadow(
                    color: VimsColors.tealLight.withValues(alpha: 0.25),
                    blurRadius: 20,
                  ),
                ],
              ),
              child: QrImageView(
                data: qrPayload,
                size: 186,
                gapless: true,
                eyeStyle: const QrEyeStyle(
                  eyeShape: QrEyeShape.square,
                  color: VimsColors.midnight,
                ),
                dataModuleStyle: const QrDataModuleStyle(
                  dataModuleShape: QrDataModuleShape.square,
                  color: VimsColors.midnight,
                ),
              ),
            ),
            const SizedBox(height: 14),
            Text(
              p.eventName.isNotEmpty ? p.eventName : 'VIMS Events',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: VimsColors.tealLight,
                fontSize: 12.5,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 3),
            Text(
              'Scan to join event · Tap card to flip',
              style: TextStyle(
                color: Colors.white.withValues(alpha: 0.62),
                fontSize: 11,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
      back: FlipBusinessCard(
        profile: p,
        finish: _finish,
        avatarBytes: _avatarBytes,
        interactive: false,
      ),
      actions: [
        OutlinedButton.icon(
          onPressed: () {
            Clipboard.setData(ClipboardData(text: qrPayload));
            Navigator.of(context).pop();
            VimsSonner.success(context, 'Event QR link copied!');
          },
          icon: const Icon(Icons.copy_rounded, size: 16),
          label: const Text('Copy Link', style: TextStyle(fontWeight: FontWeight.w800)),
          style: OutlinedButton.styleFrom(
            foregroundColor: VimsColors.sand,
            backgroundColor: VimsColors.midnight.withValues(alpha: 0.85),
            side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.45)),
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
        ElevatedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            _handleShare(p, qrPayload);
          },
          icon: const Icon(Icons.ios_share_rounded, size: 16),
          label: const Text('Share', style: TextStyle(fontWeight: FontWeight.w800)),
          style: ElevatedButton.styleFrom(
            backgroundColor: VimsColors.teal,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.profile;
    if (p == null) {
      return const Center(child: CircularProgressIndicator(color: VimsColors.gold));
    }
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final qrPayload = '${detectWebOrigin()}/e/${p.eventSlug}';

    return ListView(
      controller: widget.scrollController,
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 168),
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Text(
              'Business Card',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextButton.icon(
                  onPressed: () => _openMyQrPopup(p, qrPayload),
                  icon: const Icon(Icons.qr_code_2_rounded, size: 18),
                  label: const Text('My QR', style: TextStyle(fontWeight: FontWeight.w800)),
                  style: TextButton.styleFrom(foregroundColor: VimsColors.tealLight),
                ),
                TextButton.icon(
                  onPressed: () => _openEditCardSheet(p),
                  icon: const Icon(Icons.edit_outlined, size: 17),
                  label: const Text('Edit', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ],
        ),
        const SizedBox(height: 8),

        // 3 Signature Finishes: Navy · Ivory · Obsidian
        Row(
          children: [
            _finishChip(CardFinish.navy, 'Navy', VimsColors.navy),
            const SizedBox(width: 8),
            _finishChip(CardFinish.ivory, 'Ivory', const Color(0xFFF4EFE4)),
            const SizedBox(width: 8),
            _finishChip(CardFinish.obsidian, 'Obsidian', const Color(0xFF090D16)),
          ],
        ),
        const SizedBox(height: 14),

        // Clean Digital Business Card (Tap -> Spotlight Pop-Up with 3D Half-Flip, Zero QR, Zero share icon)
        VimsPopIn(
          child: RepaintBoundary(
            key: _cardBoundaryKey,
            child: FlipBusinessCard(
              profile: p,
              finish: _finish,
              avatarBytes: _avatarBytes,
              interactive: true,
              halfFlipOnTap: false,
              onTapCard: () => _openCardSpotlightPopup(p),
            ),
          ),
        ),
        const SizedBox(height: 14),

        // Direct Download & Share Actions
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: _downloading ? null : () => _handleDownload(p),
                icon: const Icon(Icons.download_rounded, size: 18),
                label: Text(
                  _downloading ? 'Saving…' : 'Download',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                ),
                style: OutlinedButton.styleFrom(
                  foregroundColor: isDark ? VimsColors.sand : VimsColors.navy,
                  side: BorderSide(
                    color: isDark ? VimsColors.gold.withValues(alpha: 0.45) : VimsColors.navy,
                    width: 1.3,
                  ),
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: ElevatedButton.icon(
                onPressed: _sharing ? null : () => _handleShare(p, qrPayload),
                icon: const Icon(Icons.ios_share_rounded, size: 18),
                label: Text(
                  _sharing ? 'Sharing…' : 'Share',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 20),

        // Inline Settings (No separate page!)
        const Padding(
          padding: EdgeInsets.only(left: 4, bottom: 8),
          child: Text(
            'Settings',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
        ),
        VimsGlassCard(
          radius: 20,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
          child: Column(
            children: [
              SwitchListTile(
                value: widget.isDark,
                onChanged: (v) {
                  if (widget.onSetThemeMode != null) {
                    widget.onSetThemeMode!(v ? 'dark' : 'light');
                  } else {
                    widget.onToggleDark(v);
                  }
                },
                contentPadding: EdgeInsets.zero,
                activeThumbColor: VimsColors.teal,
                secondary: Icon(
                  widget.isDark ? Icons.dark_mode_rounded : Icons.light_mode_rounded,
                  color: VimsColors.gold,
                  size: 21,
                ),
                title: const Text(
                  'Dark Mode',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                ),
              ),
              Divider(height: 1, color: VimsColors.gold.withValues(alpha: 0.14)),
              SwitchListTile(
                value: p.isPaused,
                onChanged: _savingPrivacy ? null : (v) => _togglePause(p, v),
                contentPadding: EdgeInsets.zero,
                activeThumbColor: VimsColors.teal,
                secondary: const Icon(
                  Icons.visibility_off_outlined,
                  color: VimsColors.tealLight,
                  size: 21,
                ),
                title: const Text(
                  'Hide Profile',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                ),
              ),
              Divider(height: 1, color: VimsColors.gold.withValues(alpha: 0.14)),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.contacts_rounded, color: VimsColors.gold, size: 21),
                title: const Text(
                  'Saved Contacts',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                ),
                trailing: const Icon(Icons.chevron_right_rounded, color: VimsColors.mutedDark),
                onTap: () => pushVimsPage(context, const SavedContactsBookPage()),
              ),
              if (widget.hasOrganiserAccount && widget.onSwitchToOrganiser != null) ...[
                Divider(height: 1, color: VimsColors.gold.withValues(alpha: 0.14)),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.event_available_rounded, color: VimsColors.gold, size: 21),
                  title: const Text(
                    'Switch to Organiser Portal',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                  ),
                  subtitle: const Text(
                    'Manage your events using your same email',
                    style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                  ),
                  trailing: const Icon(Icons.chevron_right_rounded, color: VimsColors.mutedDark),
                  onTap: widget.onSwitchToOrganiser,
                ),
              ] else if (!widget.hasOrganiserAccount && widget.onWantToHostEvent != null) ...[
                Divider(height: 1, color: VimsColors.gold.withValues(alpha: 0.14)),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.campaign_rounded, color: VimsColors.gold, size: 21),
                  title: const Text(
                    'Want to host an event?',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                  ),
                  subtitle: const Text(
                    'Set up Organiser access on your same email',
                    style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                  ),
                  trailing: const Icon(Icons.chevron_right_rounded, color: VimsColors.mutedDark),
                  onTap: widget.onWantToHostEvent,
                ),
              ],
              Divider(height: 1, color: VimsColors.gold.withValues(alpha: 0.14)),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.logout_rounded, color: Color(0xFFF43F5E), size: 21),
                title: const Text(
                  'Sign Out',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: Color(0xFFF43F5E),
                  ),
                ),
                onTap: widget.onLogout,
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _finishChip(CardFinish f, String label, Color dot) {
    final active = _finish == f;
    return GestureDetector(
      onTap: () => _selectFinish(f),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(999),
          color: Theme.of(context).cardColor,
          border: Border.all(
            color: active ? VimsColors.teal : VimsColors.gold.withValues(alpha: 0.3),
            width: active ? 1.8 : 1,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 12,
              height: 12,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: dot,
                border: Border.all(color: VimsColors.gold, width: 1.3),
              ),
            ),
            const SizedBox(width: 6),
            Text(label, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
          ],
        ),
      ),
    );
  }
}

/// Clean Dedicated Settings Page inside Profile: Theme (Light / Dark / System), Privacy, Account & Sign Out
class AttendeeSettingsPage extends StatefulWidget {
  final AttendeeProfile profile;
  final String themeModePref;
  final ValueChanged<String> onSetThemeMode;
  final VoidCallback? onSwitchPortal;
  final VoidCallback onPrivacyUpdated;
  final VoidCallback onLogout;

  const AttendeeSettingsPage({
    super.key,
    required this.profile,
    required this.themeModePref,
    required this.onSetThemeMode,
    this.onSwitchPortal,
    required this.onPrivacyUpdated,
    required this.onLogout,
  });

  @override
  State<AttendeeSettingsPage> createState() => _AttendeeSettingsPageState();
}

class _AttendeeSettingsPageState extends State<AttendeeSettingsPage> {
  late String _mode;
  late bool _paused;
  bool _savingPrivacy = false;

  @override
  void initState() {
    super.initState();
    _mode = widget.themeModePref;
    _paused = widget.profile.isPaused;
  }

  Future<void> _togglePause(bool val) async {
    setState(() {
      _paused = val;
      _savingPrivacy = true;
    });
    try {
      await VimsApiService.updateMe({'isPaused': val});
      widget.onPrivacyUpdated();
      if (!mounted) return;
      VimsSonner.show(context, val
              ? 'Discovery paused — your profile is hidden from new searches.'
              : 'Discovery active — event members can request to connect.');
    } catch (e) {
      if (mounted) {
        setState(() => _paused = !val);
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _savingPrivacy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return VimsFullPageScaffold(
      title: 'Settings',
      subtitle: widget.profile.fullName,
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        children: [
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Appearance & Theme',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                const Text(
                  'Choose how VIMS Events looks across your device.',
                  style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    _modeBtn('dark', 'Dark', Icons.dark_mode_rounded),
                    const SizedBox(width: 8),
                    _modeBtn('light', 'Light', Icons.light_mode_rounded),
                    const SizedBox(width: 8),
                    _modeBtn('system', 'System', Icons.brightness_auto_rounded),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Networking & Contact Privacy',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                const Text(
                  'Your phone, email, and full visiting card are ALWAYS hidden until you accept a connection request.',
                  style: TextStyle(fontSize: 11.5, color: VimsColors.tealLight, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 8),
                SwitchListTile(
                  value: _paused,
                  onChanged: _savingPrivacy ? null : _togglePause,
                  contentPadding: EdgeInsets.zero,
                  activeColor: VimsColors.teal,
                  title: const Text('Pause Directory Discovery',
                      style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                  subtitle: const Text(
                    'Hide my name from new event attendees (existing connections remain active)',
                    style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          if (widget.onSwitchPortal != null) ...[
            VimsGlassCard(
              onTap: () {
                Navigator.of(context).pop();
                widget.onSwitchPortal!();
              },
              child: const Row(
                children: [
                  Icon(Icons.swap_horiz_rounded, color: VimsColors.gold, size: 22),
                  SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Switch Portal',
                            style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                        Text('Open Organiser Studio or Super Admin Console',
                            style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
                      ],
                    ),
                  ),
                  Icon(Icons.chevron_right_rounded, color: VimsColors.mutedDark),
                ],
              ),
            ),
            const SizedBox(height: 12),
          ],

          ElevatedButton.icon(
            onPressed: () {
              widget.onLogout();
            },
            icon: const Icon(Icons.logout_rounded, size: 18),
            label: const Text('Sign Out', style: TextStyle(fontWeight: FontWeight.w800)),
            style: ElevatedButton.styleFrom(
              backgroundColor: VimsColors.rose,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
          ),
        ],
      ),
    );
  }

  Widget _modeBtn(String key, String label, IconData icon) {
    final active = _mode == key;
    return Expanded(
      child: GestureDetector(
        onTap: () {
          setState(() => _mode = key);
          widget.onSetThemeMode(key);
        },
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 11),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(13),
            color: active ? VimsColors.teal : Colors.transparent,
            border: Border.all(
              color: active ? VimsColors.teal : VimsColors.gold.withValues(alpha: 0.30),
            ),
          ),
          child: Column(
            children: [
              Icon(icon, size: 18, color: active ? Colors.white : VimsColors.mutedDark),
              const SizedBox(height: 4),
              Text(
                label,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w800,
                  color: active ? Colors.white : VimsColors.mutedDark,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
