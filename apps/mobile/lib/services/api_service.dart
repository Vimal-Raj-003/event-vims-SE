import 'dart:convert';
import 'dart:typed_data';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class CardFields {
  String firstName;
  String lastName;
  String email;
  String phone;
  String designation;
  String company;
  String industry;
  String city;
  String address;
  String websiteUrl;

  CardFields({
    this.firstName = '',
    this.lastName = '',
    this.email = '',
    this.phone = '',
    this.designation = '',
    this.company = '',
    this.industry = 'Software',
    this.city = '',
    this.address = '',
    this.websiteUrl = '',
  });

  factory CardFields.fromJson(Map<String, dynamic> j) => CardFields(
        firstName: (j['firstName'] ?? '') as String,
        lastName: (j['lastName'] ?? '') as String,
        email: (j['email'] ?? '') as String,
        phone: (j['phone'] ?? '') as String,
        designation: (j['designation'] ?? '') as String,
        company: (j['company'] ?? '') as String,
        industry: ((j['industry'] ?? '') as String).isEmpty
            ? 'Software'
            : j['industry'] as String,
        city: (j['city'] ?? '') as String,
        address: (j['address'] ?? '') as String,
        websiteUrl: (j['websiteUrl'] ?? '') as String,
      );
}

class OcrScanResult {
  final String source;
  final int confidence;
  final int qualityScore;
  final CardFields fields;

  OcrScanResult({
    required this.source,
    required this.confidence,
    required this.qualityScore,
    required this.fields,
  });

  factory OcrScanResult.fromJson(Map<String, dynamic> j) => OcrScanResult(
        source: (j['source'] ?? 'ocr') as String,
        confidence: (j['confidence'] ?? 0) as int,
        qualityScore: (j['qualityScore'] ?? 0) as int,
        fields: CardFields.fromJson((j['fields'] ?? {}) as Map<String, dynamic>),
      );
}

class PreviewAttendee {
  final String id;
  final String name;
  final String designation;
  final String company;
  final String industry;
  final String city;
  final int completeness;
  final bool isTopRated;

  PreviewAttendee({
    required this.id,
    required this.name,
    required this.designation,
    required this.company,
    required this.industry,
    required this.city,
    required this.completeness,
    required this.isTopRated,
  });

  factory PreviewAttendee.fromJson(Map<String, dynamic> j) => PreviewAttendee(
        id: (j['id'] ?? '') as String,
        name: (j['name'] ?? '') as String,
        designation: (j['designation'] ?? '') as String,
        company: (j['company'] ?? '') as String,
        industry: (j['industry'] ?? '') as String,
        city: (j['city'] ?? '') as String,
        completeness: (j['completeness'] ?? 0) as int,
        isTopRated: (j['isTopRated'] ?? false) as bool,
      );
}

class MobileSession {
  final String accessToken;
  final String eventId;
  final String eventName;
  final String name;
  final String email;
  final String phone;
  final String designation;
  final String company;
  final String city;
  final int completeness;
  final int connectionsSentCount;

  MobileSession({
    required this.accessToken,
    required this.eventId,
    required this.eventName,
    required this.name,
    required this.email,
    required this.phone,
    required this.designation,
    required this.company,
    required this.city,
    required this.completeness,
    required this.connectionsSentCount,
  });

  Map<String, dynamic> toJson() => {
        'accessToken': accessToken,
        'eventId': eventId,
        'eventName': eventName,
        'name': name,
        'email': email,
        'phone': phone,
        'designation': designation,
        'company': company,
        'city': city,
        'completeness': completeness,
        'connectionsSentCount': connectionsSentCount,
      };

  factory MobileSession.fromJson(Map<String, dynamic> j) => MobileSession(
        accessToken: (j['accessToken'] ?? '') as String,
        eventId: (j['eventId'] ?? '') as String,
        eventName: (j['eventName'] ?? '') as String,
        name: (j['name'] ?? '') as String,
        email: (j['email'] ?? '') as String,
        phone: (j['phone'] ?? '') as String,
        designation: (j['designation'] ?? '') as String,
        company: (j['company'] ?? '') as String,
        city: (j['city'] ?? '') as String,
        completeness: (j['completeness'] ?? 100) as int,
        connectionsSentCount: (j['connectionsSentCount'] ?? 0) as int,
      );
}

class ApiService {
  static const _apiUrlKey = 'vims_rust_api_url';
  static const _sessionKey = 'vims_mobile_session';
  static const defaultApiUrl = 'http://localhost:4000/api/v1';

  static Future<String> getApiUrl() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_apiUrlKey);
    return (saved != null && saved.trim().isNotEmpty) ? saved.trim() : defaultApiUrl;
  }

  static Future<void> setApiUrl(String url) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_apiUrlKey, url.trim().replaceAll(RegExp(r'/+$'), ''));
  }

  static Future<MobileSession?> getSession() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_sessionKey);
    if (raw == null) return null;
    try {
      return MobileSession.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return null;
    }
  }

  static Future<void> saveSession(MobileSession session) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_sessionKey, jsonEncode(session.toJson()));
  }

  static Future<void> clearSession() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_sessionKey);
  }

  /// Calls `POST /api/v1/ocr/scan-card` (works on Android, iOS, and Web)
  static Future<OcrScanResult> scanVisitingCardBytes(Uint8List bytes, String filename) async {
    final baseUrl = await getApiUrl();
    final req = http.MultipartRequest('POST', Uri.parse('$baseUrl/ocr/scan-card'));
    req.files.add(http.MultipartFile.fromBytes('image', bytes, filename: filename));
    final streamed = await req.send();
    final body = await streamed.stream.bytesToString();
    if (streamed.statusCode < 200 || streamed.statusCode >= 300) {
      throw Exception('OCR scan failed (${streamed.statusCode})');
    }
    return OcrScanResult.fromJson(jsonDecode(body) as Map<String, dynamic>);
  }

  /// Calls Rust Axum `GET /api/v1/public/events/:eventId/preview-attendees`
  static Future<List<PreviewAttendee>> fetchPreviewAttendees(
    String eventId, {
    String? category,
    String? search,
  }) async {
    final baseUrl = await getApiUrl();
    final query = <String, String>{};
    if (category != null && category != 'All') query['category'] = category;
    if (search != null && search.trim().isNotEmpty) query['search'] = search.trim();

    final uri = Uri.parse('$baseUrl/public/events/$eventId/preview-attendees')
        .replace(queryParameters: query.isEmpty ? null : query);
    final res = await http.get(uri);
    if (res.statusCode != 200) return [];
    final list = jsonDecode(res.body) as List<dynamic>;
    return list
        .map((e) => PreviewAttendee.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  /// Calls Rust Axum `POST /api/v1/auth/attendee/quick-onboard`
  static Future<Map<String, dynamic>> quickOnboard(Map<String, dynamic> payload) async {
    final baseUrl = await getApiUrl();
    final res = await http.post(
      Uri.parse('$baseUrl/auth/attendee/quick-onboard'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode(payload),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw Exception(data['message']?.toString() ?? 'Could not join event');
    }
    return data;
  }
}
