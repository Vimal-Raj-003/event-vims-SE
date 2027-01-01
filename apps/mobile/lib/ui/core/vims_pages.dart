import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../data/models/vims_models.dart';
import '../../data/services/browser_helper.dart';
import '../../data/services/vims_api_service.dart';
import 'vims_popups.dart';
import 'vims_skeletons.dart';
import 'vims_sonner.dart';
import 'vims_theme.dart';

/// Smooth native slide-from-right full-page route framed cleanly inside VimsPhoneCanvas
Future<T?> pushVimsPage<T>(BuildContext context, Widget page) {
  return Navigator.of(context).push<T>(
    PageRouteBuilder<T>(
      transitionDuration: const Duration(milliseconds: 260),
      reverseTransitionDuration: const Duration(milliseconds: 220),
      pageBuilder: (_, __, ___) => VimsPhoneCanvas(child: page),
      transitionsBuilder: (_, animation, __, child) {
        final offset = Tween<Offset>(
          begin: const Offset(1.0, 0.0),
          end: Offset.zero,
        ).animate(CurvedAnimation(parent: animation, curve: Curves.easeOutCubic));
        return SlideTransition(position: offset, child: child);
      },
    ),
  );
}

/// Shared frosted-glass full-page scaffold with crisp ← Back bar
class VimsFullPageScaffold extends StatelessWidget {
  final String title;
  final String? subtitle;
  final Widget? leadingWidget;
  final List<Widget>? actions;
  final Widget body;
  final VoidCallback? onBack;

  const VimsFullPageScaffold({
    super.key,
    required this.title,
    this.subtitle,
    this.leadingWidget,
    this.actions,
    required this.body,
    this.onBack,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      backgroundColor: Colors.transparent,
      appBar: PreferredSize(
        preferredSize: const Size.fromHeight(60),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 6),
          decoration: BoxDecoration(
            color: isDark
                ? VimsColors.midnight.withValues(alpha: 0.94)
                : VimsColors.cream.withValues(alpha: 0.96),
            border: Border(
              bottom: BorderSide(
                color: isDark ? VimsColors.gold.withValues(alpha: 0.16) : VimsColors.sandBorder,
              ),
            ),
          ),
          child: SafeArea(
            bottom: false,
            child: Row(
              children: [
                IconButton(
                  onPressed: onBack ?? () => Navigator.of(context).maybePop(),
                  tooltip: 'Back',
                  icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 19),
                ),
                if (leadingWidget != null) ...[
                  leadingWidget!,
                  const SizedBox(width: 10),
                ],
                Expanded(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800),
                      ),
                      if (subtitle != null && subtitle!.isNotEmpty)
                        Text(
                          subtitle!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                        ),
                    ],
                  ),
                ),
                if (actions != null) ...actions!,
              ],
            ),
          ),
        ),
      ),
      body: body,
    );
  }
}

/// Full-Screen WhatsApp / Instagram DM Style Private Chat Page
class VimsPrivateChatPage extends StatefulWidget {
  final String peerId;
  final String peerName;
  final String peerSubtitle;

  const VimsPrivateChatPage({
    super.key,
    required this.peerId,
    required this.peerName,
    this.peerSubtitle = '',
  });

  @override
  State<VimsPrivateChatPage> createState() => _VimsPrivateChatPageState();
}

class _VimsPrivateChatPageState extends State<VimsPrivateChatPage> {
  final _msgCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  List<Map<String, dynamic>> _msgs = [];
  bool _loading = true;
  bool _sending = false;
  Timer? _pollTimer;

  @override
  void initState() {
    super.initState();
    _load();
    _pollTimer = Timer.periodic(const Duration(seconds: 4), (_) => _load(silent: true));
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _msgCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  String _initials(String name) {
    final p = name.trim().split(RegExp(r'\s+')).where((s) => s.isNotEmpty).toList();
    if (p.isEmpty) return 'M';
    return p.map((e) => e[0]).take(2).join().toUpperCase();
  }

  Future<void> _load({bool silent = false}) async {
    try {
      final list = await VimsApiService.getChatMessages(widget.peerId);
      if (!mounted) return;
      final hadMore = list.length != _msgs.length;
      setState(() => _msgs = list);
      if (hadMore) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (_scrollCtrl.hasClients) {
            _scrollCtrl.animateTo(
              _scrollCtrl.position.maxScrollExtent,
              duration: const Duration(milliseconds: 220),
              curve: Curves.easeOut,
            );
          }
        });
      }
    } finally {
      if (mounted && !silent) setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    final body = _msgCtrl.text.trim();
    if (body.isEmpty || _sending) return;
    setState(() => _sending = true);
    _msgCtrl.clear();
    try {
      await VimsApiService.sendChatMessage(widget.peerId, body);
      await _load(silent: true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return VimsFullPageScaffold(
      title: widget.peerName,
      subtitle: widget.peerSubtitle.isNotEmpty ? widget.peerSubtitle : 'Private Conversation · Live',
      leadingWidget: Stack(
        clipBehavior: Clip.none,
        children: [
          CircleAvatar(
            radius: 18,
            backgroundColor: VimsColors.teal,
            child: Text(
              _initials(widget.peerName),
              style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w800),
            ),
          ),
          Positioned(
            right: -1,
            bottom: -1,
            child: Container(
              width: 10,
              height: 10,
              decoration: BoxDecoration(
                color: VimsColors.emerald,
                shape: BoxShape.circle,
                border: Border.all(
                  color: isDark ? VimsColors.midnight : Colors.white,
                  width: 1.5,
                ),
              ),
            ),
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: _loading
                ? const VimsChatSkeleton()
                : _msgs.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(28),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Container(
                                width: 64,
                                height: 64,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: VimsColors.teal.withValues(alpha: 0.14),
                                ),
                                child: const Icon(Icons.chat_bubble_outline_rounded,
                                    color: VimsColors.tealLight, size: 28),
                              ),
                              const SizedBox(height: 14),
                              Text(
                                'Start chatting with ${widget.peerName}',
                                textAlign: TextAlign.center,
                                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                              ),
                              const SizedBox(height: 4),
                              const Text(
                                'Messages sync live across devices & trigger mobile alerts.',
                                textAlign: TextAlign.center,
                                style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                              ),
                            ],
                          ),
                        ),
                      )
                    : ListView.builder(
                        controller: _scrollCtrl,
                        padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
                        itemCount: _msgs.length,
                        itemBuilder: (_, i) {
                          final m = _msgs[i];
                          final isMe = m['isMe'] == true;
                          return Align(
                            alignment: isMe ? Alignment.centerRight : Alignment.centerLeft,
                            child: Container(
                              constraints: const BoxConstraints(maxWidth: 290),
                              margin: const EdgeInsets.only(bottom: 10),
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.only(
                                  topLeft: const Radius.circular(18),
                                  topRight: const Radius.circular(18),
                                  bottomLeft: Radius.circular(isMe ? 18 : 4),
                                  bottomRight: Radius.circular(isMe ? 4 : 18),
                                ),
                                gradient: isMe
                                    ? const LinearGradient(
                                        colors: [VimsColors.teal, Color(0xFF0A736A)],
                                      )
                                    : null,
                                color: isMe
                                    ? null
                                    : (isDark ? const Color(0xFF16243E) : Colors.white),
                                border: isMe
                                    ? null
                                    : Border.all(
                                        color: isDark
                                            ? VimsColors.gold.withValues(alpha: 0.16)
                                            : VimsColors.sandBorder,
                                      ),
                              ),
                              child: Text(
                                (m['body'] ?? '').toString(),
                                style: TextStyle(
                                  color: isMe
                                      ? Colors.white
                                      : (isDark ? VimsColors.cream : VimsColors.midnight),
                                  fontSize: 13.5,
                                  height: 1.35,
                                ),
                              ),
                            ),
                          );
                        },
                      ),
          ),
          // Sleek Pill Message Composer
          Container(
            padding: EdgeInsets.fromLTRB(
              14,
              10,
              14,
              MediaQuery.viewInsetsOf(context).bottom + 14,
            ),
            decoration: BoxDecoration(
              color: isDark
                  ? VimsColors.midnight.withValues(alpha: 0.95)
                  : Colors.white.withValues(alpha: 0.96),
              border: Border(
                top: BorderSide(
                  color: isDark ? VimsColors.gold.withValues(alpha: 0.16) : VimsColors.sandBorder,
                ),
              ),
            ),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _msgCtrl,
                    textInputAction: TextInputAction.send,
                    decoration: InputDecoration(
                      hintText: 'Message ${widget.peerName}…',
                      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: BorderSide(color: VimsColors.gold.withValues(alpha: 0.22)),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: BorderSide(color: VimsColors.gold.withValues(alpha: 0.22)),
                      ),
                    ),
                    onSubmitted: (_) => _send(),
                  ),
                ),
                const SizedBox(width: 8),
                InkWell(
                  onTap: _send,
                  borderRadius: BorderRadius.circular(99),
                  child: Container(
                    width: 44,
                    height: 44,
                    decoration: const BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: LinearGradient(colors: [VimsColors.teal, Color(0xFF0A736A)]),
                    ),
                    child: const Icon(Icons.send_rounded, color: Colors.white, size: 19),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Full-Screen Executive Member Profile Page (Strictly obeys pre-accept privacy!)
class VimsMemberProfilePage extends StatelessWidget {
  final String fullName;
  final String initials;
  final String designation;
  final String company;
  final String industry;
  final String city;
  final String phone;
  final String email;
  final String eventName;
  final String connectionStatus; // NONE | PENDING | ACCEPTED
  final String? peerId;
  final VoidCallback? onConnect;

  const VimsMemberProfilePage({
    super.key,
    required this.fullName,
    required this.initials,
    required this.designation,
    required this.company,
    this.industry = '',
    this.city = '',
    this.phone = '',
    this.email = '',
    this.eventName = '',
    required this.connectionStatus,
    this.peerId,
    this.onConnect,
  });

  bool get _isConnected => connectionStatus == 'ACCEPTED';

  void _copy(BuildContext context, String label, String value) {
    Clipboard.setData(ClipboardData(text: value));
    VimsSonner.show(context, '$label copied!');
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return VimsFullPageScaffold(
      title: 'Member Profile',
      subtitle: _isConnected ? 'Connected · Full Access' : 'Event Member',
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 36),
        children: [
          // Executive Hero Identity Card
          Container(
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(26),
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [Color(0xFF0C1D3B), Color(0xFF132C56), Color(0xFF081427)],
              ),
              border: Border.all(color: VimsColors.gold.withValues(alpha: 0.38)),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.38),
                  blurRadius: 28,
                  offset: const Offset(0, 12),
                ),
              ],
            ),
            child: Column(
              children: [
                Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Container(
                      width: 74,
                      height: 74,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        gradient: LinearGradient(
                          colors: _isConnected
                              ? const [VimsColors.teal, Color(0xFF0D9488)]
                              : const [VimsColors.sand, VimsColors.gold],
                        ),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        initials,
                        style: TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.w800,
                          color: _isConnected ? Colors.white : VimsColors.midnight,
                        ),
                      ),
                    ),
                    if (_isConnected)
                      Positioned(
                        right: -2,
                        bottom: -2,
                        child: Container(
                          width: 24,
                          height: 24,
                          decoration: BoxDecoration(
                            color: VimsColors.emerald,
                            shape: BoxShape.circle,
                            border: Border.all(color: const Color(0xFF0C1D3B), width: 2.5),
                          ),
                          child: const Icon(Icons.check, size: 13, color: Colors.white),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 14),
                Text(
                  fullName,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 21,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                  ),
                ),
                if (designation.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    designation,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                      color: VimsColors.sand,
                    ),
                  ),
                ],
                if (company.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    company,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 12.5, color: Color(0xFFCBD5E1)),
                  ),
                ],
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 4),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(999),
                    color: _isConnected
                        ? VimsColors.emerald.withValues(alpha: 0.22)
                        : connectionStatus == 'PENDING'
                            ? VimsColors.amber.withValues(alpha: 0.22)
                            : VimsColors.gold.withValues(alpha: 0.18),
                  ),
                  child: Text(
                    _isConnected
                        ? 'Connected Member'
                        : connectionStatus == 'PENDING'
                            ? 'Connection Request Sent'
                            : 'Not Connected Yet',
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      color: _isConnected
                          ? const Color(0xFF6EE7B7)
                          : connectionStatus == 'PENDING'
                              ? VimsColors.amber
                              : VimsColors.gold,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),

          // Business Information Section (Privacy-enforced)
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Business Details',
                    style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 12),
                if (company.isNotEmpty)
                  _detailRow(context, Icons.business_rounded, 'Company', company),
                if (designation.isNotEmpty)
                  _detailRow(context, Icons.badge_outlined, 'Profession', designation),
                if (_isConnected && industry.isNotEmpty)
                  _detailRow(context, Icons.category_outlined, 'Industry', industry),
                if (_isConnected && city.isNotEmpty)
                  _detailRow(context, Icons.location_on_outlined, 'City', city),
                if (_isConnected && eventName.isNotEmpty)
                  _detailRow(context, Icons.event_rounded, 'Event', eventName),
                if (_isConnected && phone.isNotEmpty)
                  _detailRow(context, Icons.phone_outlined, 'Phone', phone, copyable: true),
                if (_isConnected && email.isNotEmpty)
                  _detailRow(context, Icons.email_outlined, 'Email', email, copyable: true),
                if (!_isConnected)
                  Container(
                    margin: const EdgeInsets.only(top: 6),
                    padding: const EdgeInsets.all(13),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(14),
                      color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
                      border: Border.all(color: VimsColors.gold.withValues(alpha: 0.25)),
                    ),
                    child: const Row(
                      children: [
                        Icon(Icons.lock_outline_rounded, color: VimsColors.gold, size: 18),
                        SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            'Phone, email, industry, city & private chat unlock automatically once they accept your connection request.',
                            style: TextStyle(fontSize: 12, color: VimsColors.mutedDark, height: 1.35),
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 16),

          // Action CTA
          if (_isConnected && peerId != null) ...[
            ElevatedButton.icon(
              onPressed: () => pushVimsPage(
                context,
                VimsPrivateChatPage(
                  peerId: peerId!,
                  peerName: fullName,
                  peerSubtitle: [designation, company].where((s) => s.isNotEmpty).join(' · '),
                ),
              ),
              icon: const Icon(Icons.chat_bubble_outline_rounded, size: 18),
              label: const Text('Start Private Chat', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
              style: ElevatedButton.styleFrom(
                backgroundColor: VimsColors.teal,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 15),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
            ),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: () async {
                try {
                  await VimsApiService.downloadAttendeeVCard(peerId!, fullName);
                  if (context.mounted) {
                    VimsSonner.show(context, 'Saved $fullName contact card (.vcf)!');
                  }
                } catch (e) {
                  if (context.mounted) {
                    VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
                  }
                }
              },
              icon: const Icon(Icons.contact_phone_outlined, size: 18),
              label: const Text('Download Contact Card (.vcf)',
                  style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
              style: OutlinedButton.styleFrom(
                padding: const EdgeInsets.symmetric(vertical: 14),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
            ),
          ] else if (connectionStatus == 'NONE' && onConnect != null)
            ElevatedButton.icon(
              onPressed: () {
                onConnect!();
                Navigator.of(context).pop();
              },
              icon: const Icon(Icons.person_add_alt_1_rounded, size: 18),
              label: const Text('Send Connection Request',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
              style: ElevatedButton.styleFrom(
                backgroundColor: VimsColors.teal,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 15),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
            ),
        ],
      ),
    );
  }

  Widget _detailRow(
    BuildContext context,
    IconData icon,
    String label,
    String value, {
    bool copyable = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        children: [
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(10),
              color: VimsColors.gold.withValues(alpha: 0.14),
            ),
            child: Icon(icon, size: 16, color: VimsColors.gold),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: const TextStyle(fontSize: 10.5, color: VimsColors.mutedDark)),
                Text(value, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
              ],
            ),
          ),
          if (copyable)
            IconButton(
              onPressed: () => _copy(context, label, value),
              icon: const Icon(Icons.copy_rounded, size: 17, color: VimsColors.tealLight),
            ),
        ],
      ),
    );
  }
}

/// Full-Screen Event QR Showcase & Share Page (Zero popups!)
class VimsEventQrPage extends StatelessWidget {
  final String eventName;
  final String venue;
  final String? organiserName;
  final String qrUrl;
  final VoidCallback? onCustomiseInvite;

  const VimsEventQrPage({
    super.key,
    required this.eventName,
    required this.venue,
    this.organiserName,
    required this.qrUrl,
    this.onCustomiseInvite,
  });

  @override
  Widget build(BuildContext context) {
    return VimsFullPageScaffold(
      title: 'Event QR Code',
      subtitle: 'Ready to scan & share',
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 18, 16, 36),
        children: [
          Container(
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(28),
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [Color(0xFF0A1628), Color(0xFF132C56), Color(0xFF071120)],
              ),
              border: Border.all(color: VimsColors.gold.withValues(alpha: 0.45), width: 1.4),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.45),
                  blurRadius: 32,
                  offset: const Offset(0, 14),
                ),
              ],
            ),
            child: Column(
              children: [
                const Text(
                  'EVENT CHECK-IN QR',
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 2.0,
                    color: VimsColors.gold,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  eventName,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                  ),
                ),
                if (venue.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    venue,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 12.5, color: Color(0xFFCBD5E1)),
                  ),
                ],
                const SizedBox(height: 20),
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(22),
                  ),
                  child: QrImageView(data: qrUrl, size: 205),
                ),
                const SizedBox(height: 16),
                if (organiserName != null && organiserName!.isNotEmpty)
                  Text(
                    'Hosted by $organiserName',
                    style: const TextStyle(fontSize: 11.5, color: Colors.white70),
                  ),
                const SizedBox(height: 4),
                const Text(
                  'Scan with any phone camera to check in & connect',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: VimsColors.tealLight),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          ElevatedButton.icon(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: qrUrl));
              VimsSonner.show(context, 'Event Check-In link copied!');
            },
            icon: const Icon(Icons.copy_rounded, size: 17),
            label: const Text('Copy Event Check-In Link',
                style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
            style: ElevatedButton.styleFrom(
              backgroundColor: VimsColors.teal,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            ),
          ),
          if (onCustomiseInvite != null) ...[
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: () {
                Navigator.of(context).pop();
                onCustomiseInvite!();
              },
              icon: const Icon(Icons.auto_awesome_rounded, size: 17, color: VimsColors.gold),
              label: const Text('Customise Invitation Poster',
                  style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
              style: OutlinedButton.styleFrom(
                padding: const EdgeInsets.symmetric(vertical: 14),
                side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.45)),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Full-Screen Account & Portal Switcher Page (Replaces all Profile & Portal Switcher popups!)
class VimsAccountPage extends StatelessWidget {
  final String name;
  final String email;
  final String subtitle;
  final String roleLabel;
  final Color badgeColor;
  final String currentPortal; // attendee | organiser | super_admin
  final ValueChanged<String> onSelectPortal;
  final ValueChanged<bool>? onToggleDark;
  final VoidCallback? onLogout;

  const VimsAccountPage({
    super.key,
    required this.name,
    required this.email,
    this.subtitle = '',
    required this.roleLabel,
    required this.badgeColor,
    required this.currentPortal,
    required this.onSelectPortal,
    this.onToggleDark,
    this.onLogout,
  });

  String _initials(String s) {
    final parts = s.trim().split(RegExp(r'\s+')).where((x) => x.isNotEmpty).toList();
    if (parts.isEmpty) return 'VC';
    return parts.map((e) => e[0]).take(2).join().toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return VimsFullPageScaffold(
      title: 'Account & Portals',
      subtitle: roleLabel,
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 36),
        children: [
          if (name.isNotEmpty || email.isNotEmpty) ...[
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(24),
                gradient: const LinearGradient(
                  colors: [VimsColors.midnight, Color(0xFF102446), Color(0xFF0C3542)],
                ),
                border: Border.all(color: VimsColors.gold.withValues(alpha: 0.30)),
              ),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 28,
                    backgroundColor: badgeColor,
                    child: Text(
                      _initials(name.isNotEmpty ? name : email),
                      style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(name.isNotEmpty ? name : roleLabel,
                            style: const TextStyle(
                                fontSize: 17, fontWeight: FontWeight.w800, color: Colors.white)),
                        if (subtitle.isNotEmpty)
                          Text(subtitle, style: const TextStyle(fontSize: 12, color: Colors.white70)),
                        if (email.isNotEmpty)
                          Text(email, style: const TextStyle(fontSize: 11.5, color: VimsColors.tealLight)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
          ],

          if (onToggleDark != null) ...[
            VimsGlassCard(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Row(
                children: [
                  Container(
                    width: 38,
                    height: 38,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      color: (isDark ? VimsColors.gold : const Color(0xFFF59E0B)).withValues(alpha: 0.14),
                    ),
                    child: Icon(
                      isDark ? Icons.nightlight_round : Icons.wb_sunny_rounded,
                      color: isDark ? VimsColors.gold : const Color(0xFFF59E0B),
                      size: 19,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Appearance',
                          style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                        ),
                        Text(
                          isDark ? 'Dark Mode' : 'Light Mode',
                          style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                        ),
                      ],
                    ),
                  ),
                  VimsThemeToggleButton(
                    isDark: isDark,
                    onToggleDark: onToggleDark!,
                    compact: false,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
          ],

          const Padding(
            padding: EdgeInsets.only(left: 4, bottom: 10),
            child: Text('Switch VConnect Portal',
                style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800)),
          ),
          _portalTile(
            context,
            isDark: isDark,
            active: currentPortal == 'attendee',
            icon: Icons.qr_code_2_rounded,
            color: VimsColors.teal,
            title: 'Attendee App',
            desc: 'Event Communities, QR Check-In, Card Scanner, Chat & Business Card',
            onTap: () {
              Navigator.of(context).pop();
              onSelectPortal('attendee');
            },
          ),
          _portalTile(
            context,
            isDark: isDark,
            active: currentPortal == 'organiser',
            icon: Icons.event_available_rounded,
            color: VimsColors.gold,
            title: 'Organiser Studio',
            desc: 'Live Analytics, Event Groups, Member Exports, Live Alerts & Invitations',
            onTap: () {
              Navigator.of(context).pop();
              onSelectPortal('organiser');
            },
          ),
          _portalTile(
            context,
            isDark: isDark,
            active: currentPortal == 'super_admin',
            icon: Icons.shield_rounded,
            color: const Color(0xFFF43F5E),
            title: 'Super Admin Console',
            desc: 'Platform Governance, Approvals, Organisers & Audit Logs',
            onTap: () {
              Navigator.of(context).pop();
              onSelectPortal('super_admin');
            },
          ),
          if (onLogout != null) ...[
            const SizedBox(height: 20),
            ElevatedButton.icon(
              onPressed: () {
                onLogout!();
              },
              icon: const Icon(Icons.logout_rounded, size: 18),
              label: const Text('Sign Out', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
              style: ElevatedButton.styleFrom(
                backgroundColor: VimsColors.rose,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 14),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _portalTile(
    BuildContext context, {
    required bool isDark,
    required bool active,
    required IconData icon,
    required Color color,
    required String title,
    required String desc,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(18),
          color: isDark ? Colors.white.withValues(alpha: active ? 0.08 : 0.04) : Colors.white,
          border: Border.all(
            color: active ? color : (isDark ? VimsColors.gold.withValues(alpha: 0.16) : VimsColors.sandBorder),
            width: active ? 1.5 : 1,
          ),
        ),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(14),
                color: color.withValues(alpha: 0.16),
              ),
              child: Icon(icon, color: color, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Text(title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                      if (active) ...[
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            color: color.withValues(alpha: 0.20),
                          ),
                          child: Text('ACTIVE',
                              style: TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: color)),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(desc, style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
                ],
              ),
            ),
            const Icon(Icons.chevron_right_rounded, color: VimsColors.mutedDark),
          ],
        ),
      ),
    );
  }
}

/// Full-Screen Edit Business Card Page (Zero popups!)
class VimsEditBusinessCardPage extends StatefulWidget {
  final AttendeeProfile profile;
  final VoidCallback onSaved;

  const VimsEditBusinessCardPage({
    super.key,
    required this.profile,
    required this.onSaved,
  });

  @override
  State<VimsEditBusinessCardPage> createState() => _VimsEditBusinessCardPageState();
}

class _VimsEditBusinessCardPageState extends State<VimsEditBusinessCardPage> {
  late final TextEditingController _fnameCtrl;
  late final TextEditingController _lnameCtrl;
  late final TextEditingController _companyCtrl;
  late final TextEditingController _desigCtrl;
  late final TextEditingController _phoneCtrl;
  late final TextEditingController _cityCtrl;
  late final TextEditingController _industryCtrl;
  Uint8List? _photoBytes;
  bool _photoChanged = false;
  bool _saving = false;
  final _picker = ImagePicker();

  @override
  void initState() {
    super.initState();
    final p = widget.profile;
    _fnameCtrl = TextEditingController(text: p.firstName);
    _lnameCtrl = TextEditingController(text: p.lastName);
    _companyCtrl = TextEditingController(text: p.company);
    _desigCtrl = TextEditingController(text: p.designation);
    _phoneCtrl = TextEditingController(text: p.phone);
    _cityCtrl = TextEditingController(text: p.city);
    _industryCtrl = TextEditingController(text: p.industry);
    VimsApiService.loadProfilePhoto(p.email).then((b) {
      if (mounted && b != null) setState(() => _photoBytes = b);
    });
  }

  Future<void> _pickPhoto() async {
    final file = await _picker.pickImage(
      source: ImageSource.gallery,
      maxWidth: 360,
      imageQuality: 82,
    );
    if (file == null) return;
    final bytes = await file.readAsBytes();
    if (!mounted) return;
    setState(() {
      _photoBytes = bytes;
      _photoChanged = true;
    });
  }

  @override
  void dispose() {
    _fnameCtrl.dispose();
    _lnameCtrl.dispose();
    _companyCtrl.dispose();
    _desigCtrl.dispose();
    _phoneCtrl.dispose();
    _cityCtrl.dispose();
    _industryCtrl.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_saving) return;
    setState(() => _saving = true);
    try {
      await VimsApiService.updateMe({
        'firstName': _fnameCtrl.text.trim(),
        'lastName': _lnameCtrl.text.trim(),
        'company': _companyCtrl.text.trim(),
        'designation': _desigCtrl.text.trim(),
        'phone': _phoneCtrl.text.trim(),
        'city': _cityCtrl.text.trim(),
        'industry': _industryCtrl.text.trim(),
      });
      if (_photoChanged) {
        await VimsApiService.saveProfilePhoto(widget.profile.email, _photoBytes);
      }
      widget.onSaved();
      if (!mounted) return;
      VimsSonner.show(context, 'Business card updated!');
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return VimsFullPageScaffold(
      title: 'Edit Business Card',
      subtitle: 'Changes update your digital card live',
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 36),
        children: [
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Photo', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                Row(
                  children: [
                    GestureDetector(
                      onTap: _pickPhoto,
                      child: CircleAvatar(
                        radius: 28,
                        backgroundColor: VimsColors.navy,
                        backgroundImage: _photoBytes != null ? MemoryImage(_photoBytes!) : null,
                        child: _photoBytes == null
                            ? Text(
                                widget.profile.initials,
                                style: const TextStyle(
                                  color: VimsColors.sand,
                                  fontWeight: FontWeight.w800,
                                  fontSize: 16,
                                ),
                              )
                            : null,
                      ),
                    ),
                    const SizedBox(width: 12),
                    OutlinedButton.icon(
                      onPressed: _pickPhoto,
                      icon: const Icon(Icons.photo_camera_outlined, size: 17),
                      label: Text(
                        _photoBytes == null ? 'Add Photo' : 'Change Photo',
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5),
                      ),
                    ),
                    if (_photoBytes != null) ...[
                      const SizedBox(width: 6),
                      TextButton(
                        onPressed: () => setState(() {
                          _photoBytes = null;
                          _photoChanged = true;
                        }),
                        child: const Text(
                          'Remove',
                          style: TextStyle(
                            color: Color(0xFFF43F5E),
                            fontWeight: FontWeight.w700,
                            fontSize: 12,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 16),
                const Text('Identity', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _fnameCtrl,
                        decoration: const InputDecoration(labelText: 'First Name'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _lnameCtrl,
                        decoration: const InputDecoration(labelText: 'Last Name'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                const Text('Professional Info', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                TextField(
                  controller: _desigCtrl,
                  decoration: const InputDecoration(labelText: 'Profession / Role'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _companyCtrl,
                  decoration: const InputDecoration(labelText: 'Company'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _industryCtrl,
                  decoration: const InputDecoration(labelText: 'Industry'),
                ),
                const SizedBox(height: 14),
                const Text('Contact Details', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                TextField(
                  controller: _phoneCtrl,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(labelText: 'Phone Number'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _cityCtrl,
                  decoration: const InputDecoration(labelText: 'City'),
                ),
                const SizedBox(height: 18),
                ElevatedButton(
                  onPressed: _saving ? null : _save,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 15),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: Text(
                    _saving ? 'Saving…' : 'Save Business Card',
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Full-page Saved Visiting-Card Contacts Book (Search, Edit, Delete, Excel & vCard Export)
class SavedContactsBookPage extends StatefulWidget {
  final List<ScannedCardDraft>? initialContactsForTest;

  const SavedContactsBookPage({super.key, this.initialContactsForTest});

  @override
  State<SavedContactsBookPage> createState() => _SavedContactsBookPageState();
}

class _SavedContactsBookPageState extends State<SavedContactsBookPage> {
  final _searchCtrl = TextEditingController();
  String _query = '';
  bool _loading = true;
  bool _exporting = false;
  String? _error;
  List<ScannedCardDraft> _contacts = [];

  @override
  void initState() {
    super.initState();
    if (widget.initialContactsForTest != null) {
      _contacts = List<ScannedCardDraft>.from(widget.initialContactsForTest!);
      _loading = false;
    } else {
      _load();
    }
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await VimsApiService.listSavedContacts();
      if (mounted) setState(() => _contacts = list);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _editContact(ScannedCardDraft c) async {
    final nameCtrl = TextEditingController(text: c.name);
    final compCtrl = TextEditingController(text: c.company);
    final phoneCtrl = TextEditingController(text: c.phone);
    final emailCtrl = TextEditingController(text: c.email);
    final addrCtrl = TextEditingController(text: c.address);

    final ok = await showVimsGlassDialog<bool>(
      context: context,
      builder: (ctx) => VimsPopupSurface(
        borderTint: VimsColors.teal,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.edit_note_rounded, color: VimsColors.tealLight, size: 22),
                  SizedBox(width: 8),
                  Text('Edit Saved Contact',
                      style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800)),
                ],
              ),
              const SizedBox(height: 14),
              TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Name')),
              const SizedBox(height: 8),
              TextField(controller: compCtrl, decoration: const InputDecoration(labelText: 'Company')),
              const SizedBox(height: 8),
              TextField(controller: phoneCtrl, decoration: const InputDecoration(labelText: 'Phone')),
              const SizedBox(height: 8),
              TextField(controller: emailCtrl, decoration: const InputDecoration(labelText: 'Email')),
              const SizedBox(height: 8),
              TextField(controller: addrCtrl, decoration: const InputDecoration(labelText: 'Address / Notes')),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => Navigator.of(ctx).pop(false),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: const Text('Cancel', style: TextStyle(fontWeight: FontWeight.w700)),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: () => Navigator.of(ctx).pop(true),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.teal,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: const Text('Save', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    if (ok == true) {
      c.name = nameCtrl.text.trim();
      c.company = compCtrl.text.trim();
      c.phone = phoneCtrl.text.trim();
      c.email = emailCtrl.text.trim();
      c.address = addrCtrl.text.trim();
      try {
        await VimsApiService.updateContactInDb(c);
        if (mounted) {
          setState(() {});
          VimsSonner.show(context, 'Contact updated!');
        }
      } catch (e) {
        if (mounted) {
          VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
        }
      }
    }
    nameCtrl.dispose();
    compCtrl.dispose();
    phoneCtrl.dispose();
    emailCtrl.dispose();
    addrCtrl.dispose();
  }

  Future<void> _deleteContact(ScannedCardDraft c) async {
    final id = c.dbId;
    if (id == null) return;
    final confirmed = await showVimsConfirmPopup(
      context: context,
      title: 'Delete Contact?',
      message: 'Remove "${c.phoneDisplayName}" from your saved contacts?',
      confirmLabel: 'Delete',
      accentColor: VimsColors.rose,
      icon: Icons.delete_outline_rounded,
    );
    if (confirmed != true) return;
    try {
      await VimsApiService.deleteContactInDb(id);
      if (mounted) {
        setState(() => _contacts.removeWhere((item) => item.dbId == id));
        VimsSonner.show(context, 'Contact deleted.');
      }
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  Future<void> _exportExcel(List<ScannedCardDraft> items) async {
    if (_exporting || items.isEmpty) return;
    setState(() => _exporting = true);
    try {
      await VimsApiService.downloadContactsExcel(items);
      if (mounted) {
        VimsSonner.show(context, 'Exported ${items.length} contact(s) to Excel!');
      }
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  Future<void> _exportVcf(List<ScannedCardDraft> items) async {
    if (_exporting || items.isEmpty) return;
    setState(() => _exporting = true);
    try {
      await VimsApiService.saveCardsToPhone(items, 'vims-saved-contacts.vcf');
      if (mounted) {
        VimsSonner.show(context, 'Saved ${items.length} contact(s) as .vcf!');
      }
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final q = _query.trim().toLowerCase();
    final filtered = _contacts.where((c) {
      if (q.isEmpty) return true;
      return c.name.toLowerCase().contains(q) ||
          c.company.toLowerCase().contains(q) ||
          c.phone.toLowerCase().contains(q) ||
          c.email.toLowerCase().contains(q);
    }).toList();

    return VimsFullPageScaffold(
      title: 'My Saved Contacts',
      subtitle: '${_contacts.length} visiting-card contact(s)',
      actions: [
        IconButton(onPressed: _load, tooltip: 'Refresh', icon: const Icon(Icons.refresh_rounded, size: 20)),
      ],
      body: RefreshIndicator(
        onRefresh: _load,
        color: VimsColors.gold,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 36),
          children: [
            VimsGlassCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: _searchCtrl,
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.search_rounded, size: 20),
                      hintText: 'Search contacts by name, company, phone, or email…',
                      suffixIcon: _query.isNotEmpty
                          ? IconButton(
                              onPressed: () {
                                _searchCtrl.clear();
                                setState(() => _query = '');
                              },
                              icon: const Icon(Icons.close_rounded, size: 18),
                            )
                          : null,
                    ),
                    onChanged: (v) => setState(() => _query = v),
                  ),
                  if (filtered.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: ElevatedButton.icon(
                            onPressed: _exporting ? null : () => _exportExcel(filtered),
                            icon: const Icon(Icons.table_chart_outlined, size: 16),
                            label: const Text('Export Excel', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: VimsColors.teal,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 11),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: _exporting ? null : () => _exportVcf(filtered),
                            icon: const Icon(Icons.contact_phone_outlined, size: 16),
                            label: const Text('Save to Phone (.vcf)', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                            style: OutlinedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(vertical: 11),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                  const SizedBox(height: 14),
                  if (_loading)
                    const VimsListSkeleton(count: 4, showAvatar: true, showTrailingPill: false)
                  else if (_error != null)
                    VimsEmptyStateCard(
                      compact: true,
                      icon: Icons.error_outline_rounded,
                      accentColor: const Color(0xFFF43F5E),
                      title: 'Could not load saved cards',
                      subtitle: _error!,
                      actionLabel: 'Retry',
                      actionIcon: Icons.refresh_rounded,
                      onAction: _load,
                    )
                  else if (filtered.isEmpty)
                    VimsEmptyStateCard(
                      compact: true,
                      icon: Icons.contact_page_outlined,
                      accentColor: VimsColors.gold,
                      title: 'No saved visiting cards yet',
                      subtitle: 'Scan physical visiting cards from the Scan tab to build your searchable contact book.',
                      actionLabel: 'Go Back',
                      actionIcon: Icons.arrow_back_rounded,
                      onAction: () => Navigator.of(context).pop(),
                    )
                  else
                    ...filtered.map(
                      (c) => Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(14),
                          color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
                          border: Border.all(color: VimsColors.gold.withValues(alpha: 0.16)),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    c.phoneDisplayName,
                                    style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                                  ),
                                  if (c.phone.isNotEmpty)
                                    Text(c.phone, style: const TextStyle(fontSize: 12, color: VimsColors.tealLight)),
                                  if (c.email.isNotEmpty)
                                    Text(c.email, style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
                                  if (c.address.isNotEmpty)
                                    Text(c.address, style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark)),
                                ],
                              ),
                            ),
                            IconButton(
                              onPressed: () => _editContact(c),
                              tooltip: 'Edit Contact',
                              icon: const Icon(Icons.edit_outlined, size: 18, color: VimsColors.gold),
                            ),
                            IconButton(
                              onPressed: () => _deleteContact(c),
                              tooltip: 'Delete Contact',
                              icon: const Icon(Icons.delete_outline_rounded, size: 18, color: Color(0xFFF43F5E)),
                            ),
                          ],
                        ),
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
