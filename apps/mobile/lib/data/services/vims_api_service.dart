import 'dart:convert';
import 'dart:typed_data';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import '../models/vims_models.dart';
import 'browser_helper.dart';

/// Complete REST Client talking directly to the untouched Rust Axum Backend (:3002/api/v1)
class VimsApiService {
  static const _sessionKey = 'vims_flutter_session';
  static const _apiOverrideKey = 'vims_flutter_api_base';
  static const _themeKey = 'vims_flutter_dark';
  static const _themeModeKey = 'vims_flutter_theme_mode';
  static const _finishKey = 'vims_flutter_finish';

  /// Builds the authenticated WebSocket URL (`/ws?token=...`) from `apiBase`.
  static Uri? buildAuthenticatedWsUri(String apiBase, String? token) {
    final cleanToken = (token ?? '').trim();
    if (cleanToken.isEmpty) return null;
    final uri = Uri.tryParse(apiBase);
    if (uri == null || uri.host.isEmpty) return null;
    final wsProto = uri.scheme == 'https' ? 'wss' : 'ws';
    return Uri(
      scheme: wsProto,
      host: uri.host,
      port: uri.hasPort ? uri.port : null,
      path: '/ws',
      queryParameters: {'token': cleanToken},
    );
  }

  static Future<String> getApiBase() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_apiOverrideKey);
    if (saved != null && saved.trim().isNotEmpty) {
      return saved.trim().replaceAll(RegExp(r'/+$'), '');
    }
    return detectDefaultApiBase();
  }

  static Future<VimsUserSession?> loadSession() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_sessionKey);
    if (raw == null) return null;
    try {
      return VimsUserSession.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return null;
    }
  }

  static Future<void> saveSession(VimsUserSession session) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_sessionKey, jsonEncode(session.toJson()));
  }

  static Future<void> clearSession() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_sessionKey);
  }

  static Future<bool> loadDarkMode() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_themeKey) ?? true;
  }

  static Future<void> saveDarkMode(bool isDark) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_themeKey, isDark);
    await prefs.setString(_themeModeKey, isDark ? 'dark' : 'light');
  }

  /// Loads theme preference: `'dark'`, `'light'`, or `'system'`.
  static Future<String> loadThemeMode() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_themeModeKey);
    if (saved == 'light' || saved == 'dark' || saved == 'system') return saved!;
    final legacyDark = prefs.getBool(_themeKey);
    if (legacyDark == false) return 'light';
    return 'dark';
  }

  static Future<void> saveThemeMode(String mode) async {
    final clean = (mode == 'light' || mode == 'system') ? mode : 'dark';
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_themeModeKey, clean);
    await prefs.setBool(_themeKey, clean != 'light');
  }

  static Future<String> loadCardFinish() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_finishKey) ?? 'navy';
  }

  static Future<void> saveCardFinish(String finish) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_finishKey, finish);
  }

  static Future<Uint8List?> loadProfilePhoto(String email) async {
    final key = 'vims_profile_photo_${email.trim().toLowerCase()}';
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(key);
    if (raw == null || raw.isEmpty) return null;
    try {
      return base64Decode(raw);
    } catch (_) {
      return null;
    }
  }

  static Future<void> saveProfilePhoto(String email, Uint8List? bytes) async {
    final key = 'vims_profile_photo_${email.trim().toLowerCase()}';
    final prefs = await SharedPreferences.getInstance();
    if (bytes == null || bytes.isEmpty) {
      await prefs.remove(key);
    } else {
      await prefs.setString(key, base64Encode(bytes));
    }
  }

  static Future<Map<String, String>> _headers({bool json = true}) async {
    final session = await loadSession();
    final h = <String, String>{};
    if (json) h['Content-Type'] = 'application/json';
    if (session != null && session.token.isNotEmpty) {
      h['Authorization'] = 'Bearer ${session.token}';
    }
    return h;
  }

  static dynamic _decodeOrThrow(http.Response res) {
    final body = res.body;
    dynamic parsed;
    try {
      parsed = body.isEmpty ? <String, dynamic>{} : jsonDecode(body);
    } catch (_) {
      parsed = {'message': body};
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      final msg = (parsed is Map && parsed['message'] != null)
          ? parsed['message'].toString()
          : 'Request failed (HTTP ${res.statusCode})';
      throw Exception(msg);
    }
    return parsed;
  }

  // ── PUBLIC & ATTENDEE AUTH ──

  static Future<Map<String, dynamic>> getPublicEvent(String slug) async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/public/events/${Uri.encodeComponent(slug)}'));
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> checkAttendee(String eventSlug, String identifier) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/attendee/check'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'eventSlug': eventSlug, 'identifier': identifier}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> sendAttendeeOtp(
    String eventSlug,
    String identifier, {
    bool isMobile = false,
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/attendee/send-otp'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'eventSlug': eventSlug,
        'identifier': identifier,
        if (isMobile) 'mobile': identifier,
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> verifyAttendeeOtp(
    String eventSlug,
    String identifier,
    String otp, {
    bool isMobile = false,
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/attendee/verify-otp'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'eventSlug': eventSlug,
        'identifier': identifier,
        if (isMobile) 'mobile': identifier,
        'otp': otp,
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> walkInRegister(Map<String, dynamic> payload) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/attendee/walkin'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode(payload),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  // ── ATTENDEE PORTAL ──

  static Future<AttendeeProfile> getMe() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/attendees/me'), headers: await _headers());
    return AttendeeProfile.fromJson(Map<String, dynamic>.from(_decodeOrThrow(res) as Map));
  }

  static Future<Map<String, dynamic>> updateMe(Map<String, dynamic> payload) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/attendees/me'),
      headers: await _headers(),
      body: jsonEncode(payload),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<AttendeeHistory> getMyHistory() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/attendees/me/history'), headers: await _headers());
    return AttendeeHistory.fromJson(Map<String, dynamic>.from(_decodeOrThrow(res) as Map));
  }

  static Future<List<PublicEventSummary>> listPublicEvents({String search = ''}) async {
    final base = await getApiBase();
    final uri = Uri.parse('$base/public/events').replace(
      queryParameters: search.trim().isEmpty ? null : {'search': search.trim()},
    );
    final res = await http.get(uri, headers: {'Accept': 'application/json'});
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(PublicEventSummary.fromJson)
        .toList();
  }

  static Future<Map<String, dynamic>> registerForPublicEvent(String eventIdOrSlug) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/events/$eventIdOrSlug/register'),
      headers: await _headers(),
    );
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    final freshToken = (data['accessToken'] ?? '').toString().trim();
    if (freshToken.isNotEmpty) {
      final current = await loadSession();
      if (current != null) {
        await saveSession(
          VimsUserSession(
            token: freshToken,
            role: current.role,
            email: current.email,
            name: current.name,
            eventId: (data['eventId'] ?? current.eventId)?.toString(),
            eventSlug: (data['slug'] ?? current.eventSlug)?.toString(),
          ),
        );
      }
    }
    return data;
  }

  static Future<List<DirectoryMember>> listEventAttendees(String eventId, {String q = ''}) async {
    final base = await getApiBase();
    final uri = Uri.parse('$base/events/$eventId/attendees')
        .replace(queryParameters: q.trim().isEmpty ? null : {'q': q.trim()});
    final res = await http.get(uri, headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(DirectoryMember.fromJson)
        .toList();
  }

  static Future<List<ConnectionSummary>> listConnections() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/connections'), headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(ConnectionSummary.fromJson)
        .toList();
  }

  static Future<void> sendConnectionRequest(String receiverId, String eventId) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/connections/request'),
      headers: await _headers(),
      body: jsonEncode({'receiverId': receiverId, 'eventId': eventId}),
    );
    _decodeOrThrow(res);
  }

  static Future<void> respondConnection(String id, String action) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/connections/$id/respond'),
      headers: await _headers(),
      body: jsonEncode({'action': action}),
    );
    _decodeOrThrow(res);
  }

  static Future<List<Map<String, dynamic>>> getChatMessages(String peerId) async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/chat/$peerId/messages'), headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['messages'] as List?) ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
  }

  static Future<void> sendChatMessage(String peerId, String body) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/chat/$peerId/messages'),
      headers: await _headers(),
      body: jsonEncode({'body': body}),
    );
    _decodeOrThrow(res);
  }

  static Future<List<Map<String, dynamic>>> getNotifications() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/notifications'), headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
  }

  // ── VISITING CARD OCR, CONTACTS, EXCEL & VCARD ──

  static Future<List<ScannedCardDraft>> scanVisitingCard(Uint8List bytes, String filename) async {
    final session = await loadSession();
    if (session == null || session.token.trim().isEmpty) {
      throw Exception('Please sign in first to scan visiting cards.');
    }
    final base = await getApiBase();
    final req = http.MultipartRequest('POST', Uri.parse('$base/ocr/scan-card'));
    final h = await _headers(json: false);
    req.headers.addAll(h);
    req.files.add(http.MultipartFile.fromBytes('image', bytes, filename: filename));
    final streamed = await req.send();
    final body = await streamed.stream.bytesToString();
    if (streamed.statusCode < 200 || streamed.statusCode >= 300) {
      String msg = 'Card scan failed (HTTP ${streamed.statusCode})';
      try {
        final parsed = jsonDecode(body);
        if (parsed is Map && parsed['message'] != null && parsed['message'].toString().trim().isNotEmpty) {
          msg = parsed['message'].toString();
        }
      } catch (_) {}
      throw Exception(msg);
    }
    final data = jsonDecode(body) as Map<String, dynamic>;
    final rawCards = (data['cards'] is List && (data['cards'] as List).isNotEmpty)
        ? (data['cards'] as List)
        : (data['fields'] != null
            ? [
                {'fields': data['fields'], 'cropPreview': data['cropPreview']}
              ]
            : const []);

    final out = <ScannedCardDraft>[];
    for (final entry in rawCards) {
      if (entry is! Map) continue;
      final f = (entry['fields'] as Map?) ?? const {};
      final name = '${f['firstName'] ?? ''} ${f['lastName'] ?? ''}'.trim();
      final company = (f['company'] ?? '').toString().trim();
      final phonesList = (f['phones'] is List)
          ? (f['phones'] as List).map((e) => e.toString().trim()).where((s) => s.isNotEmpty).toList()
          : <String>[];
      final phone = phonesList.length > 1
          ? phonesList.join(' / ')
          : (f['phone'] ?? (phonesList.isNotEmpty ? phonesList.first : '')).toString().trim();
      final email = (f['email'] ?? '').toString().trim();
      final address = (f['address'] ?? f['city'] ?? '').toString().trim();
      final designation = (f['designation'] ?? '').toString().trim();
      final websiteUrl = (f['websiteUrl'] ?? '').toString().trim();
      final linkedinUrl = (f['linkedinUrl'] ?? '').toString().trim();
      if (name.isEmpty && company.isEmpty && phone.isEmpty && email.isEmpty) continue;
      out.add(ScannedCardDraft(
        name: name,
        company: company,
        designation: designation,
        phone: phone,
        email: email,
        address: address,
        websiteUrl: websiteUrl,
        linkedinUrl: linkedinUrl,
        previewBase64: entry['cropPreview']?.toString(),
      ));
    }
    return out;
  }

  static Future<List<ScannedCardDraft>> listSavedContacts() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/attendees/me/contacts'), headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().map((c) {
      return ScannedCardDraft(
        dbId: c['id']?.toString(),
        name: (c['fullName'] ?? '').toString(),
        company: (c['company'] ?? '').toString(),
        phone: (c['phone'] ?? '').toString(),
        email: (c['email'] ?? '').toString(),
        address: (c['notes'] ?? c['city'] ?? '').toString(),
      );
    }).toList();
  }

  static Future<String?> saveContactToDb(ScannedCardDraft c) async {
    final base = await getApiBase();
    final city = c.address.contains(',') ? c.address.split(',').last.trim() : c.address.trim();
    final res = await http.post(
      Uri.parse('$base/attendees/me/contacts'),
      headers: await _headers(),
      body: jsonEncode({
        'fullName': c.name.trim().isNotEmpty ? c.name.trim() : c.company.trim(),
        'company': c.company.trim(),
        'phone': c.phone.trim(),
        'email': c.email.trim(),
        'city': city,
        'notes': c.address.trim(),
        'source': 'ocr',
      }),
    );
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return data['id']?.toString();
  }

  static Future<void> updateContactInDb(ScannedCardDraft c) async {
    if (c.dbId == null) return;
    final base = await getApiBase();
    final city = c.address.contains(',') ? c.address.split(',').last.trim() : c.address.trim();
    await http.patch(
      Uri.parse('$base/attendees/me/contacts/${c.dbId}'),
      headers: await _headers(),
      body: jsonEncode({
        'fullName': c.name.trim().isNotEmpty ? c.name.trim() : c.company.trim(),
        'company': c.company.trim(),
        'phone': c.phone.trim(),
        'email': c.email.trim(),
        'city': city,
        'notes': c.address.trim(),
      }),
    );
  }

  static Future<void> deleteContactInDb(String id) async {
    final base = await getApiBase();
    await http.delete(Uri.parse('$base/attendees/me/contacts/$id'), headers: await _headers());
  }

  static Future<void> downloadContactsExcel(List<ScannedCardDraft> cards) async {
    final base = await getApiBase();
    final payload = {
      'cards': cards
          .map((c) => {
                'name': c.name.trim().isNotEmpty ? c.name.trim() : c.company.trim(),
                'company': c.company.trim(),
                'phone': c.phone.trim(),
                'email': c.email.trim(),
                'address': c.address.trim(),
              })
          .toList(),
    };
    final res = await http.post(
      Uri.parse('$base/attendees/me/contacts/export'),
      headers: await _headers(),
      body: jsonEncode(payload),
    );
    if (res.statusCode != 200) throw Exception('Excel export failed (${res.statusCode})');
    downloadBytesInBrowser(
      res.bodyBytes,
      'vims-visiting-cards.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }

  static Future<void> saveCardsToPhone(List<ScannedCardDraft> cards, String filename) async {
    if (cards.isEmpty) return;
    final base = await getApiBase();
    final vcf = cards.map((c) {
      final fn = c.phoneDisplayName;
      final tels = c.phone
          .split(RegExp(r'[/,;]+'))
          .map((s) => s.trim())
          .where((s) => s.isNotEmpty)
          .map((p) => 'TEL;TYPE=CELL,VOICE:$p');
      final lines = <String>[
        'BEGIN:VCARD',
        'VERSION:3.0',
        'N:;$fn;;;',
        'FN:$fn',
        if (c.company.trim().isNotEmpty) 'ORG:${c.company.trim()}',
        ...tels,
        if (c.email.trim().isNotEmpty) 'EMAIL;TYPE=WORK:${c.email.trim()}',
        if (c.address.trim().isNotEmpty) 'ADR;TYPE=WORK:;;${c.address.trim()};;;;',
        'END:VCARD',
      ];
      return lines.join('\r\n');
    }).join('\r\n');

    // Call authenticated /vcard-bundle endpoint with Bearer JWT and download validated bytes
    final headers = await _headers(json: false);
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    final res = await http.post(
      Uri.parse('$base/vcard-bundle'),
      headers: headers,
      body: {
        'vcf': vcf,
        'filename': filename,
        'mode': 'attachment',
      },
    );
    if (res.statusCode < 200 || res.statusCode >= 300) {
      _decodeOrThrow(res);
    }
    downloadBytesInBrowser(
      res.bodyBytes,
      filename.endsWith('.vcf') ? filename : '$filename.vcf',
      'text/vcard; charset=utf-8',
    );
  }

  // ── ORGANISER PORTAL ──

  static Future<Map<String, dynamic>> registerUnifiedAccount({
    required String fullName,
    required String email,
    required String mobile,
    required String password,
    required String confirmPassword,
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/register'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'fullName': fullName.trim(),
        'email': email.trim(),
        'mobile': mobile.trim(),
        'password': password,
        'confirmPassword': confirmPassword,
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> verifyUnifiedEmailOtp({
    required String email,
    required String otp,
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/verify-email'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'email': email.trim(),
        'otp': otp.trim(),
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> resendUnifiedOtp({
    required String email,
    String purpose = 'VERIFY_EMAIL',
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/resend-otp'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'email': email.trim(),
        'purpose': purpose,
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> applyOrganiserWithToken({
    required String token,
    required String organisation,
    String? contactEmail,
    String? contactMobile,
    String? websiteUrl,
    String? description,
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/organiser-application'),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer $token',
      },
      body: jsonEncode({
        'organisation': organisation.trim(),
        if (contactEmail != null && contactEmail.trim().isNotEmpty)
          'contactEmail': contactEmail.trim(),
        if (contactMobile != null && contactMobile.trim().isNotEmpty)
          'contactMobile': contactMobile.trim(),
        if (websiteUrl != null && websiteUrl.trim().isNotEmpty) 'websiteUrl': websiteUrl.trim(),
        if (description != null && description.trim().isNotEmpty) 'description': description.trim(),
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> unifiedLogin(String identifier, String password) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'identifier': identifier.trim(), 'password': password}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>?> getUnifiedMe() async {
    try {
      final base = await getApiBase();
      final res = await http.get(
        Uri.parse('$base/auth/me'),
        headers: await _headers(),
      );
      if (res.statusCode < 200 || res.statusCode >= 300) return null;
      return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    } catch (_) {
      return null;
    }
  }

  static Future<Map<String, dynamic>> requestUnifiedLoginOtp(String identifier) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/login-otp/request'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'identifier': identifier.trim()}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> verifyUnifiedLoginOtp({
    required String identifier,
    required String otp,
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/login-otp/verify'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'identifier': identifier.trim(), 'otp': otp.trim()}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> requestPasswordResetOtp(String identifier) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/forgot-password'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'identifier': identifier.trim()}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> confirmPasswordReset({
    required String identifier,
    required String otp,
    required String newPassword,
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/reset-password'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'identifier': identifier.trim(),
        'otp': otp.trim(),
        'newPassword': newPassword,
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> switchPortalMode({
    required String portal,
    String? organisation,
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/switch-portal'),
      headers: await _headers(),
      body: jsonEncode({
        'portal': portal,
        if (organisation != null && organisation.trim().isNotEmpty)
          'organisation': organisation.trim(),
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> getAdminLiveLogins() async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/admin/live-logins'),
      headers: await _headers(),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> organiserLogin(String email, String password) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/organiser/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email, 'password': password}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> getOrganiserOverview() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/organiser/overview'), headers: await _headers());
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> getOrganiserAnalytics() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/organiser/analytics'), headers: await _headers());
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> createOrganiserEvent(Map<String, dynamic> payload) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/organiser/events'),
      headers: await _headers(),
      body: jsonEncode(payload),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> getEventDetails(String eventId) async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/events/$eventId'),
      headers: await _headers(),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> updateOrganiserEvent(
    String eventId,
    Map<String, dynamic> payload,
  ) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/events/$eventId'),
      headers: await _headers(),
      body: jsonEncode(payload),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> resubmitEventForApproval(String eventId) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/events/$eventId/submit-approval'),
      headers: await _headers(),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<List<Map<String, dynamic>>> getOrganiserEventMembers(String eventId) async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/organiser/events/$eventId/members'),
      headers: await _headers(),
    );
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  static Future<Map<String, dynamic>> toggleOrganiserMemberCheckIn(
    String eventId,
    String attendeeId,
    bool checkedIn,
  ) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/organiser/events/$eventId/members/$attendeeId/checkin'),
      headers: await _headers(),
      body: jsonEncode({'checkedIn': checkedIn}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> updateOrganiserProfile({
    required String name,
    required String organisation,
    required String mobile,
  }) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/organisers/me'),
      headers: await _headers(),
      body: jsonEncode({
        'name': name.trim(),
        'organisation': organisation.trim(),
        'mobile': mobile.trim(),
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<List<Map<String, dynamic>>> listEventAnnouncements(String eventId) async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/events/$eventId/announcements'),
      headers: await _headers(),
    );
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  static Future<void> downloadAttendeeVCard(String attendeeId, String displayName) async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/attendees/$attendeeId/vcard'),
      headers: await _headers(json: false),
    );
    if (res.statusCode < 200 || res.statusCode >= 300) {
      String msg = 'Could not download contact card (HTTP ${res.statusCode})';
      try {
        final d = jsonDecode(utf8.decode(res.bodyBytes));
        if (d is Map && d['message'] != null) msg = d['message'].toString();
      } catch (_) {}
      throw Exception(msg);
    }
    final safe = displayName
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-|-$'), '');
    downloadBytesInBrowser(
      res.bodyBytes,
      '${safe.isEmpty ? 'contact' : safe}.vcf',
      'text/vcard; charset=utf-8',
    );
  }

  static Future<List<Map<String, dynamic>>> getOrganiserAnnouncements() async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/organiser/announcements'),
      headers: await _headers(),
    );
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  static Future<Map<String, dynamic>> broadcastAlert(
    String eventId,
    String title,
    String body,
  ) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/organiser/announcements'),
      headers: await _headers(),
      body: jsonEncode({'eventId': eventId, 'title': title, 'body': body}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<void> downloadEventMembersExcel(String eventId, String slug) async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/organiser/events/$eventId/export'),
      headers: await _headers(json: false),
    );
    if (res.statusCode != 200) throw Exception('Export failed (${res.statusCode})');
    downloadBytesInBrowser(
      res.bodyBytes,
      'vims-$slug-members.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }

  static Future<Map<String, dynamic>> uploadEventMembersExcel(
    String eventId,
    Uint8List bytes,
    String filename,
  ) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/organiser/events/$eventId/members/import-excel'),
      headers: await _headers(),
      body: jsonEncode({
        'filename': filename,
        'base64': base64Encode(bytes),
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  // ── SUPER ADMIN PORTAL ──

  static Future<Map<String, dynamic>> superAdminLogin(String email, String password) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/super-admin/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email, 'password': password}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> getAdminOverview() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/admin/overview'), headers: await _headers());
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> getAdminAnalytics() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/admin/analytics'), headers: await _headers());
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<List<Map<String, dynamic>>> getAdminEvents() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/admin/events'), headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  static Future<void> reviewAdminEvent(String id, String action, {String? reason}) async {
    final trimmedReason = (reason ?? '').trim();
    if (action.toLowerCase() == 'reject' && trimmedReason.length < 3) {
      throw Exception('A rejection reason (at least 3 characters) is required.');
    }
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/admin/events/$id/$action'),
      headers: await _headers(),
      body: jsonEncode(trimmedReason.isNotEmpty ? {'reason': trimmedReason} : {}),
    );
    _decodeOrThrow(res);
  }

  static Future<Map<String, dynamic>> deleteAdminOrganiser(
    String id, {
    String reason = '',
  }) async {
    final base = await getApiBase();
    final trimmedReason = reason.trim();
    final uri = Uri.parse('$base/admin/organisers/$id').replace(
      queryParameters: {'confirm': 'true'},
    );
    final res = await http.delete(
      uri,
      headers: await _headers(),
      body: jsonEncode({
        'confirm': true,
        if (trimmedReason.isNotEmpty) 'reason': trimmedReason,
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<List<Map<String, dynamic>>> getAdminOrganisers() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/admin/organisers'), headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  static Future<void> toggleAdminOrganiser(String id, String action) async {
    final base = await getApiBase();
    final status = action.toLowerCase() == 'suspend' || action.toUpperCase() == 'SUSPENDED'
        ? 'SUSPENDED'
        : 'ACTIVE';
    final res = await http.patch(
      Uri.parse('$base/admin/organisers/$id/status'),
      headers: await _headers(),
      body: jsonEncode({'status': status}),
    );
    _decodeOrThrow(res);
  }

  static Future<List<Map<String, dynamic>>> getAdminAuditLogs() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/admin/audit-logs'), headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  // ── SUPER ADMIN: ORGANISER APPLICATIONS ──

  static Future<List<Map<String, dynamic>>> getAdminOrganiserApplications({
    String status = '',
  }) async {
    final base = await getApiBase();
    final uri = Uri.parse('$base/admin/organiser-applications').replace(
      queryParameters: status.trim().isEmpty ? null : {'status': status.trim().toUpperCase()},
    );
    final res = await http.get(uri, headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  static Future<Map<String, dynamic>> approveAdminOrganiserApplication(String id) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/admin/organiser-applications/$id/approve'),
      headers: await _headers(),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> rejectAdminOrganiserApplication(
    String id, {
    required String reason,
  }) async {
    final trimmed = reason.trim();
    if (trimmed.length < 3) {
      throw Exception('A rejection reason (at least 3 characters) is required.');
    }
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/admin/organiser-applications/$id/reject'),
      headers: await _headers(),
      body: jsonEncode({'reason': trimmed}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  // ── SUPER ADMIN: UNIFIED USERS MANAGEMENT ──

  static Future<List<Map<String, dynamic>>> getAdminUsers({
    String search = '',
    String status = '',
    String role = '',
  }) async {
    final base = await getApiBase();
    final qp = <String, String>{};
    if (search.trim().isNotEmpty) qp['search'] = search.trim();
    if (status.trim().isNotEmpty) qp['status'] = status.trim().toUpperCase();
    if (role.trim().isNotEmpty) qp['role'] = role.trim().toLowerCase();
    final uri = Uri.parse('$base/admin/users').replace(queryParameters: qp.isEmpty ? null : qp);
    final res = await http.get(uri, headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  static Future<Map<String, dynamic>> blockAdminUser(String id, {String reason = ''}) async {
    final base = await getApiBase();
    final trimmed = reason.trim();
    final res = await http.patch(
      Uri.parse('$base/admin/users/$id/block'),
      headers: await _headers(),
      body: jsonEncode(trimmed.isNotEmpty ? {'reason': trimmed} : {}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> unblockAdminUser(String id) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/admin/users/$id/unblock'),
      headers: await _headers(),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> setAdminUserStatus(
    String id,
    String status, {
    String reason = '',
  }) async {
    final base = await getApiBase();
    final trimmed = reason.trim();
    final res = await http.patch(
      Uri.parse('$base/admin/users/$id/status'),
      headers: await _headers(),
      body: jsonEncode({
        'status': status.trim().toUpperCase(),
        if (trimmed.isNotEmpty) 'reason': trimmed,
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<List<Map<String, dynamic>>> getAdminAttendees({
    String eventId = '',
    int pageSize = 200,
  }) async {
    final base = await getApiBase();
    final qp = <String, String>{'pageSize': '$pageSize'};
    if (eventId.trim().isNotEmpty) qp['eventId'] = eventId.trim();
    final uri = Uri.parse('$base/admin/attendees').replace(queryParameters: qp);
    final res = await http.get(uri, headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  static Future<void> downloadAdminEventsExcel() async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/admin/export/events'),
      headers: await _headers(json: false),
    );
    if (res.statusCode != 200) throw Exception('Events export failed (${res.statusCode})');
    downloadBytesInBrowser(
      res.bodyBytes,
      'vims-platform-events.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }

  static Future<void> downloadAdminAttendeesExcel({String? eventId}) async {
    final base = await getApiBase();
    final uri = Uri.parse('$base/admin/export/attendees').replace(
      queryParameters: (eventId != null && eventId.trim().isNotEmpty) ? {'eventId': eventId.trim()} : null,
    );
    final res = await http.get(uri, headers: await _headers(json: false));
    if (res.statusCode != 200) throw Exception('Attendees export failed (${res.statusCode})');
    downloadBytesInBrowser(
      res.bodyBytes,
      'vims-platform-attendees.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }

  static Future<void> archiveAdminEvent(String eventId) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/admin/events/$eventId/archive'),
      headers: await _headers(),
    );
    _decodeOrThrow(res);
  }

  static Future<Map<String, dynamic>> createAdminOrganiser({
    required String name,
    required String organisation,
    required String email,
    required String mobile,
    required String password,
  }) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/admin/organisers'),
      headers: await _headers(),
      body: jsonEncode({
        'name': name.trim(),
        'organisation': organisation.trim(),
        'email': email.trim(),
        'mobile': mobile.trim(),
        'password': password,
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> updateAdminOrganiser(
    String id, {
    String? name,
    String? organisation,
    String? email,
    String? mobile,
  }) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/admin/organisers/$id'),
      headers: await _headers(),
      body: jsonEncode({
        if (name != null) 'name': name.trim(),
        if (organisation != null) 'organisation': organisation.trim(),
        if (email != null) 'email': email.trim(),
        if (mobile != null) 'mobile': mobile.trim(),
      }),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> createAdminEvent(Map<String, dynamic> payload) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/admin/events'),
      headers: await _headers(),
      body: jsonEncode(payload),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> updateAdminEvent(
    String id,
    Map<String, dynamic> payload,
  ) async {
    final base = await getApiBase();
    final res = await http.patch(
      Uri.parse('$base/admin/events/$id'),
      headers: await _headers(),
      body: jsonEncode(payload),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<void> downloadAdminOrganisersExcel() async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/admin/export/organisers'),
      headers: await _headers(json: false),
    );
    if (res.statusCode != 200) throw Exception('Organisers export failed (${res.statusCode})');
    downloadBytesInBrowser(
      res.bodyBytes,
      'vims-organisers.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }

  static Future<void> downloadAdminSpecificEventExcel(String eventId, String slug) async {
    final base = await getApiBase();
    final res = await http.get(
      Uri.parse('$base/admin/export/event/$eventId'),
      headers: await _headers(json: false),
    );
    if (res.statusCode != 200) throw Exception('Event report export failed (${res.statusCode})');
    final safe = slug.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '-');
    downloadBytesInBrowser(
      res.bodyBytes,
      'vims-event-$safe-report.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }
}
