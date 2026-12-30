import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/network/api_client.dart';
import '../core/network/api_endpoints.dart';
import '../models/auth_models.dart';

class QrResolvedEvent {
  final String id;
  final String name;
  final String description;
  final String venue;
  final String startAt;
  final String endAt;
  final String brandPrimary;
  final String? brandLogoUrl;
  final String? bannerUrl;

  const QrResolvedEvent({
    required this.id,
    required this.name,
    required this.description,
    required this.venue,
    required this.startAt,
    required this.endAt,
    required this.brandPrimary,
    this.brandLogoUrl,
    this.bannerUrl,
  });

  factory QrResolvedEvent.fromJson(Map<String, dynamic> json) {
    return QrResolvedEvent(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? 'VIMS Event',
      description: (json['description'] as String?) ?? '',
      venue: (json['venue'] as String?) ?? '',
      startAt: (json['startAt'] as String?) ?? '',
      endAt: (json['endAt'] as String?) ?? '',
      brandPrimary: (json['brandPrimary'] as String?) ?? '#0E1F3D',
      brandLogoUrl: json['brandLogoUrl'] as String?,
      bannerUrl: json['bannerUrl'] as String?,
    );
  }
}

class AuthLoginResult {
  final AuthUser user;
  final AuthTokens tokens;
  final bool profileCompleted;
  final String? destination;

  const AuthLoginResult({
    required this.user,
    required this.tokens,
    this.profileCompleted = true,
    this.destination,
  });
}

class AuthService {
  final ApiClient _client;

  AuthService(this._client);

  // ── Unified Auth Methods ───────────────────────

  Future<AuthLoginResult> unifiedLogin({
    required String identifier,
    required String password,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.login,
      data: {
        'identifier': identifier.trim(),
        'password': password,
      },
    );
    final data = res.data ?? const {};
    final userMap = (data['user'] as Map<String, dynamic>?) ?? const {};
    return AuthLoginResult(
      user: AuthUser.fromJson(userMap),
      tokens: AuthTokens.fromJson(data),
      profileCompleted: true,
      destination: data['destination'] as String?,
    );
  }

  Future<Map<String, dynamic>> registerAccount({
    required String fullName,
    required String email,
    required String mobile,
    required String password,
    required String confirmPassword,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.register,
      data: {
        'fullName': fullName.trim(),
        'email': email.trim().toLowerCase(),
        'mobile': mobile.trim(),
        'password': password,
        'confirmPassword': confirmPassword,
      },
    );
    return res.data ?? const {};
  }

  Future<AuthLoginResult> verifyEmailOtp({
    required String email,
    required String otp,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.verifyEmail,
      data: {
        'email': email.trim().toLowerCase(),
        'otp': otp.trim(),
      },
    );
    final data = res.data ?? const {};
    final userMap = (data['user'] as Map<String, dynamic>?) ?? const {};
    return AuthLoginResult(
      user: AuthUser.fromJson(userMap),
      tokens: AuthTokens.fromJson(data),
      profileCompleted: true,
      destination: data['destination'] as String?,
    );
  }

  Future<Map<String, dynamic>> resendEmailOtp(String email) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.resendOtp,
      data: {'email': email.trim().toLowerCase()},
    );
    return res.data ?? const {};
  }

  Future<Map<String, dynamic>> requestPasswordReset(String identifier) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.forgotPassword,
      data: {'identifier': identifier.trim()},
    );
    return res.data ?? const {};
  }

  Future<Map<String, dynamic>> resetPassword({
    required String identifier,
    required String otp,
    required String newPassword,
    required String confirmPassword,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.resetPassword,
      data: {
        'identifier': identifier.trim(),
        'otp': otp.trim(),
        'newPassword': newPassword,
        'confirmPassword': confirmPassword,
      },
    );
    return res.data ?? const {};
  }

  Future<AuthUser> fetchMe() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.authMe,
    );
    final data = res.data ?? const {};
    final userMap = (data['user'] as Map<String, dynamic>?) ?? data;
    return AuthUser.fromJson(userMap);
  }

  Future<Map<String, dynamic>> joinEvent(String eventId) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.joinEvent(eventId),
    );
    return res.data ?? const {};
  }

  Future<OrganiserApplicationInfo?> fetchMyOrganiserApplication() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.organiserApplicationMe,
    );
    final appMap = res.data?['application'];
    if (appMap is Map<String, dynamic>) {
      return OrganiserApplicationInfo.fromJson(appMap);
    }
    return null;
  }

  Future<OrganiserApplicationInfo> submitOrganiserApplication({
    required String organisationName,
    required String contactName,
    required String contactEmail,
    required String contactMobile,
    String? website,
    String? eventTypes,
    String? expectedScale,
    String? notes,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.organiserApplication,
      data: {
        'organisationName': organisationName.trim(),
        'contactName': contactName.trim(),
        'contactEmail': contactEmail.trim(),
        'contactMobile': contactMobile.trim(),
        if (website != null && website.trim().isNotEmpty)
          'website': website.trim(),
        if (eventTypes != null && eventTypes.trim().isNotEmpty)
          'eventTypes': eventTypes.trim(),
        if (expectedScale != null && expectedScale.trim().isNotEmpty)
          'expectedScale': expectedScale.trim(),
        if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
      },
    );
    final appMap = (res.data?['application'] as Map<String, dynamic>?) ??
        (res.data ?? const {});
    return OrganiserApplicationInfo.fromJson(appMap);
  }

  Future<int> fetchNetworkingNowCount() async {
    try {
      final res = await _client.dio.get<Map<String, dynamic>>(
        ApiEndpoints.publicStats,
      );
      return (res.data?['networkingNow'] as num?)?.toInt() ?? 0;
    } catch (_) {
      return 0;
    }
  }

  Future<List<PublicEventOption>> fetchPublicActiveEvents() async {
    final res = await _client.dio.get<List<dynamic>>(
      ApiEndpoints.publicActiveEvents,
    );
    return (res.data ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(PublicEventOption.fromJson)
        .toList();
  }

  Future<List<PublicOrganiserOption>> fetchPublicOrganisers() async {
    final res = await _client.dio.get<List<dynamic>>(
      ApiEndpoints.publicOrganisers,
    );
    return (res.data ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(PublicOrganiserOption.fromJson)
        .toList();
  }

  Future<List<PublicEventOption>> fetchOrganiserEvents(
    String organiserId,
  ) async {
    final res = await _client.dio.get<List<dynamic>>(
      ApiEndpoints.publicOrganiserEvents(organiserId),
    );
    return (res.data ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(PublicEventOption.fromJson)
        .toList();
  }

  Future<QrResolvedEvent> resolveEventQr(String shortHash) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.qrResolve(shortHash.trim()),
    );
    final data = res.data ?? const {};
    final eventMap = (data['event'] as Map<String, dynamic>?) ?? data;
    return QrResolvedEvent.fromJson(eventMap);
  }

  Future<AuthLoginResult> quickOnboardAttendee({
    required String eventId,
    required String email,
    required String firstName,
    String? lastName,
    String? phone,
    String? designation,
    String? company,
    String? industry,
    String? city,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.attendeeQuickOnboard,
      data: {
        'eventId': eventId.trim(),
        'email': email.trim(),
        'firstName': firstName.trim(),
        if (lastName != null && lastName.trim().isNotEmpty)
          'lastName': lastName.trim(),
        if (phone != null && phone.trim().isNotEmpty) 'phone': phone.trim(),
        if (designation != null && designation.trim().isNotEmpty)
          'designation': designation.trim(),
        if (company != null && company.trim().isNotEmpty)
          'company': company.trim(),
        if (industry != null && industry.trim().isNotEmpty)
          'industry': industry.trim(),
        if (city != null && city.trim().isNotEmpty) 'city': city.trim(),
      },
    );
    final data = res.data ?? const {};
    final userMap = (data['user'] as Map<String, dynamic>?) ?? const {};
    return AuthLoginResult(
      user: AuthUser.fromJson({...userMap, 'role': 'attendee'}),
      tokens: AuthTokens.fromJson(data),
      profileCompleted: (userMap['profileCompleted'] as bool?) ?? true,
    );
  }

  Future<Map<String, dynamic>> requestAttendeeOtp({
    required String email,
    required String eventId,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.attendeeRequestOtp,
      data: {'email': email.trim(), 'eventId': eventId.trim()},
    );
    return res.data ?? const {};
  }

  Future<AuthLoginResult> verifyAttendeeOtp({
    required String email,
    required String eventId,
    required String otp,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.attendeeVerifyOtp,
      data: {
        'email': email.trim(),
        'eventId': eventId.trim(),
        'otp': otp.trim(),
      },
    );
    final data = res.data ?? const {};
    final userMap = (data['user'] as Map<String, dynamic>?) ?? const {};
    return AuthLoginResult(
      user: AuthUser.fromJson({...userMap, 'role': 'attendee'}),
      tokens: AuthTokens.fromJson(data),
      profileCompleted: (userMap['profileCompleted'] as bool?) ?? false,
    );
  }

  Future<AuthLoginResult> organiserLogin({
    required String email,
    required String password,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.organiserLogin,
      data: {'email': email.trim(), 'password': password},
    );
    final data = res.data ?? const {};
    final userMap = (data['user'] as Map<String, dynamic>?) ?? const {};
    return AuthLoginResult(
      user: AuthUser.fromJson({...userMap, 'role': 'organiser'}),
      tokens: AuthTokens.fromJson(data),
    );
  }

  Future<Map<String, dynamic>> organiserSignup({
    required String name,
    required String organisation,
    required String email,
    required String mobile,
    required String password,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.organiserSignup,
      data: {
        'name': name.trim(),
        'organisation': organisation.trim(),
        'email': email.trim(),
        'mobile': mobile.trim(),
        'password': password,
      },
    );
    return res.data ?? const {};
  }

  Future<Map<String, dynamic>> verifyOrganiserEmail({
    required String token,
    String? email,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.organiserVerify,
      data: {
        'token': token.trim(),
        if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
      },
    );
    return res.data ?? const {};
  }

  Future<Map<String, dynamic>> resendOrganiserVerification(String email) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.organiserResendVerification,
      data: {'email': email.trim()},
    );
    return res.data ?? const {};
  }

  Future<AuthLoginResult> superAdminLogin({
    required String email,
    required String password,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.superAdminLogin,
      data: {'email': email.trim(), 'password': password},
    );
    final data = res.data ?? const {};
    final userMap = (data['user'] as Map<String, dynamic>?) ?? const {};
    return AuthLoginResult(
      user: AuthUser.fromJson({...userMap, 'role': 'super-admin'}),
      tokens: AuthTokens.fromJson(data),
    );
  }
}

final authServiceProvider = Provider<AuthService>((ref) {
  return AuthService(ref.watch(apiClientProvider));
});
