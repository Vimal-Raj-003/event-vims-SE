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
  static const _finishKey = 'vims_flutter_finish';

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
  }

  static Future<String> loadCardFinish() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_finishKey) ?? 'navy';
  }

  static Future<void> saveCardFinish(String finish) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_finishKey, finish);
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

  static Future<Map<String, dynamic>> sendAttendeeOtp(String eventSlug, String identifier) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/attendee/send-otp'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'eventSlug': eventSlug, 'identifier': identifier}),
    );
    return Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
  }

  static Future<Map<String, dynamic>> verifyAttendeeOtp(
    String eventSlug,
    String identifier,
    String otp,
  ) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/auth/attendee/verify-otp'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'eventSlug': eventSlug, 'identifier': identifier, 'otp': otp}),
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
    final base = await getApiBase();
    final req = http.MultipartRequest('POST', Uri.parse('$base/ocr/scan-card'));
    final h = await _headers(json: false);
    req.headers.addAll(h);
    req.files.add(http.MultipartFile.fromBytes('image', bytes, filename: filename));
    final streamed = await req.send();
    final body = await streamed.stream.bytesToString();
    if (streamed.statusCode < 200 || streamed.statusCode >= 300) {
      throw Exception('Card scan failed (HTTP ${streamed.statusCode})');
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
      if (name.isEmpty && company.isEmpty && phone.isEmpty && email.isEmpty) continue;
      out.add(ScannedCardDraft(
        name: name,
        company: company,
        phone: phone,
        email: email,
        address: address,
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
    postVCardBundleInBrowser(base, vcf, filename);
  }

  // ── ORGANISER PORTAL ──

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

  static Future<Map<String, dynamic>> createOrganiserEvent(Map<String, dynamic> payload) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/organiser/events'),
      headers: await _headers(),
      body: jsonEncode(payload),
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

  static Future<List<Map<String, dynamic>>> getAdminEvents() async {
    final base = await getApiBase();
    final res = await http.get(Uri.parse('$base/admin/events'), headers: await _headers());
    final data = Map<String, dynamic>.from(_decodeOrThrow(res) as Map);
    return ((data['data'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
  }

  static Future<void> reviewAdminEvent(String id, String action, {String? reason}) async {
    final base = await getApiBase();
    final res = await http.post(
      Uri.parse('$base/admin/events/$id/$action'),
      headers: await _headers(),
      body: jsonEncode(reason != null && reason.trim().isNotEmpty ? {'reason': reason.trim()} : {}),
    );
    _decodeOrThrow(res);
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
}
