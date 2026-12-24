import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/network/api_client.dart';
import '../core/network/api_endpoints.dart';
import '../models/attendee_models.dart';

class AttendeeService {
  final ApiClient _client;

  AttendeeService(this._client);

  Future<AttendeeProfile> getMyProfile() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.attendeeMe,
    );
    return AttendeeProfile.fromJson(res.data ?? const {});
  }

  Future<AttendeeProfile> updateMyProfile(Map<String, dynamic> payload) async {
    final res = await _client.dio.patch<Map<String, dynamic>>(
      ApiEndpoints.attendeeMe,
      data: payload,
    );
    return AttendeeProfile.fromJson(res.data ?? const {});
  }

  Future<ProfileStatus> getProfileStatus() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.attendeeProfileStatus,
    );
    return ProfileStatus.fromJson(res.data ?? const {});
  }

  Future<ProfileStatus> saveWizardStep({
    required int step,
    required Map<String, dynamic> data,
  }) async {
    final res = await _client.dio.patch<Map<String, dynamic>>(
      ApiEndpoints.attendeeWizardStep,
      data: {'step': step, 'data': data},
    );
    return ProfileStatus.fromJson(res.data ?? const {});
  }

  Future<AttendeeProfile> getBusinessCard() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.attendeeBusinessCard,
    );
    return AttendeeProfile.fromJson(res.data ?? const {});
  }

  Future<void> trackCardShare(String method) async {
    await _client.dio.post<dynamic>(
      ApiEndpoints.attendeeCardShared,
      data: {'method': method},
    );
  }

  Future<AttendeeProfile> getPublicProfile(String attendeeId) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.attendeePublicProfile(attendeeId),
    );
    return AttendeeProfile.fromJson(res.data ?? const {});
  }

  Future<void> trackProfileView(String attendeeId, String source) async {
    try {
      await _client.dio.post<dynamic>(
        ApiEndpoints.attendeeTrackView(attendeeId),
        data: {'source': source},
      );
    } catch (_) {
      // Analytics tracking should never block navigation
    }
  }

  Future<NetworkingAnalytics> getAnalytics() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.attendeeAnalytics,
    );
    return NetworkingAnalytics.fromJson(res.data ?? const {});
  }

  Future<List<PublicAttendeeCard>> getDirectory({
    required String eventId,
    String? search,
    List<String>? businessTypes,
    List<String>? industries,
    List<String>? cities,
    List<String>? services,
    List<String>? companySizes,
    int page = 1,
    int pageSize = 50,
  }) async {
    final query = <String, dynamic>{
      'page': page,
      'pageSize': pageSize,
      if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
      if (businessTypes != null && businessTypes.isNotEmpty)
        'businessType': businessTypes.join(','),
      if (industries != null && industries.isNotEmpty)
        'industry': industries.join(','),
      if (cities != null && cities.isNotEmpty) 'city': cities.join(','),
      if (services != null && services.isNotEmpty)
        'services': services.join(','),
      if (companySizes != null && companySizes.isNotEmpty)
        'companySize': companySizes.join(','),
    };

    final res = await _client.dio.get<dynamic>(
      ApiEndpoints.eventDirectory(eventId),
      queryParameters: query,
    );
    final raw = res.data;
    final List<dynamic> list = raw is Map<String, dynamic>
        ? (raw['data'] as List<dynamic>? ?? const [])
        : (raw is List<dynamic> ? raw : const []);
    return list
        .whereType<Map<String, dynamic>>()
        .map(PublicAttendeeCard.fromJson)
        .toList();
  }

  Future<void> sendConnectionRequest({
    required String eventId,
    required String receiverId,
    String? message,
  }) async {
    await _client.dio.post<dynamic>(
      ApiEndpoints.eventConnections(eventId),
      data: {
        'receiverId': receiverId,
        if (message != null && message.trim().isNotEmpty)
          'message': message.trim(),
      },
    );
  }

  Future<List<AcceptedConnection>> getAcceptedConnections(
    String eventId,
  ) async {
    final res = await _client.dio.get<dynamic>(
      ApiEndpoints.eventConnections(eventId),
    );
    final raw = res.data;
    final list = raw is List<dynamic>
        ? raw
        : (raw is Map<String, dynamic>
            ? (raw['data'] as List<dynamic>? ?? const [])
            : const []);
    return list
        .whereType<Map<String, dynamic>>()
        .map(AcceptedConnection.fromJson)
        .toList();
  }

  Future<List<PendingConnectionRequest>> getPendingRequests(
    String eventId,
  ) async {
    final res = await _client.dio.get<dynamic>(
      ApiEndpoints.eventConnectionRequests(eventId),
    );
    final raw = res.data;
    final list = raw is List<dynamic>
        ? raw
        : (raw is Map<String, dynamic>
            ? (raw['data'] as List<dynamic>? ?? const [])
            : const []);
    return list
        .whereType<Map<String, dynamic>>()
        .map(PendingConnectionRequest.fromJson)
        .toList();
  }

  Future<void> acceptConnection(String eventId, String connectionId) async {
    await _client.dio.patch<dynamic>(
      ApiEndpoints.acceptConnection(eventId, connectionId),
    );
  }

  Future<void> declineConnection(String eventId, String connectionId) async {
    await _client.dio.patch<dynamic>(
      ApiEndpoints.declineConnection(eventId, connectionId),
    );
  }

  Future<void> withdrawConnection(String eventId, String connectionId) async {
    await _client.dio.patch<dynamic>(
      ApiEndpoints.withdrawConnection(eventId, connectionId),
    );
  }

  Future<List<SuggestionItem>> getSuggestions(
    String eventId, {
    int limit = 20,
  }) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.eventSuggestions(eventId),
      queryParameters: {'limit': limit},
    );
    final list = (res.data?['data'] as List<dynamic>?) ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(SuggestionItem.fromJson)
        .toList();
  }

  Future<void> refreshSuggestions(String eventId) async {
    await _client.dio.post<dynamic>(
      ApiEndpoints.refreshEventSuggestions(eventId),
    );
  }

  Future<List<ActivityItem>> getActivities(String eventId) async {
    final res = await _client.dio.get<dynamic>(
      ApiEndpoints.eventActivities(eventId),
      queryParameters: {'page': 1, 'pageSize': 20},
    );
    final raw = res.data;
    final list = raw is Map<String, dynamic>
        ? (raw['data'] as List<dynamic>? ?? const [])
        : (raw is List<dynamic> ? raw : const []);
    return list
        .whereType<Map<String, dynamic>>()
        .map(ActivityItem.fromJson)
        .toList();
  }

  Future<List<NotificationItem>> getNotifications() async {
    final res = await _client.dio.get<dynamic>(
      ApiEndpoints.notifications,
      queryParameters: {'page': 1, 'pageSize': 30},
    );
    final raw = res.data;
    final list = raw is Map<String, dynamic>
        ? (raw['data'] as List<dynamic>? ?? const [])
        : (raw is List<dynamic> ? raw : const []);
    return list
        .whereType<Map<String, dynamic>>()
        .map(NotificationItem.fromJson)
        .toList();
  }

  Future<void> markNotificationRead(String id) async {
    await _client.dio.patch<dynamic>(ApiEndpoints.markNotificationRead(id));
  }

  Future<void> markAllNotificationsRead() async {
    await _client.dio.patch<dynamic>(ApiEndpoints.markAllNotificationsRead);
  }

  Future<Map<String, dynamic>> exportMyData() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.attendeeDataExport,
    );
    return res.data ?? const {};
  }

  Future<void> requestAccountDeletion(String? reason) async {
    await _client.dio.post<dynamic>(
      ApiEndpoints.attendeeRequestDeletion,
      data: {
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
  }

  Future<String> getVCardContent(String attendeeId) async {
    final res = await _client.dio.get<String>(
      ApiEndpoints.attendeeVcard(attendeeId),
    );
    return res.data ?? '';
  }
}

final attendeeServiceProvider = Provider<AttendeeService>((ref) {
  return AttendeeService(ref.watch(apiClientProvider));
});
