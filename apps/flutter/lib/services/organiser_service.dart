import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/network/api_client.dart';
import '../core/network/api_endpoints.dart';
import '../models/attendee_models.dart';
import '../models/event_models.dart';

class OrganiserService {
  final ApiClient _client;

  OrganiserService(this._client);

  Future<List<VimsEvent>> getEvents() async {
    final res = await _client.dio.get<dynamic>(ApiEndpoints.events);
    final raw = res.data;
    final list = raw is List<dynamic>
        ? raw
        : (raw is Map<String, dynamic>
            ? (raw['data'] as List<dynamic>? ?? const [])
            : const []);
    return list
        .whereType<Map<String, dynamic>>()
        .map(VimsEvent.fromJson)
        .toList();
  }

  Future<VimsEvent> getEvent(String eventId) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.eventDetail(eventId),
    );
    return VimsEvent.fromJson(res.data ?? const {});
  }

  Future<VimsEvent> createEvent(Map<String, dynamic> payload) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.events,
      data: payload,
    );
    return VimsEvent.fromJson(res.data ?? const {});
  }

  Future<VimsEvent> updateEvent(
    String eventId,
    Map<String, dynamic> payload,
  ) async {
    final res = await _client.dio.patch<Map<String, dynamic>>(
      ApiEndpoints.eventDetail(eventId),
      data: payload,
    );
    return VimsEvent.fromJson(res.data ?? const {});
  }

  Future<void> publishEvent(String eventId) async {
    await _client.dio.post<dynamic>(ApiEndpoints.publishEvent(eventId));
  }

  Future<void> deleteEvent(String eventId) async {
    await _client.dio.delete<dynamic>(ApiEndpoints.eventDetail(eventId));
  }

  Future<EventLiveStats> getEventStats(String eventId) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.eventStats(eventId),
    );
    return EventLiveStats.fromJson(res.data ?? const {});
  }

  Future<List<AttendeeProfile>> getEventAttendees(
    String eventId, {
    String? search,
    int page = 1,
  }) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.eventAttendees(eventId),
      queryParameters: {
        'page': page,
        'pageSize': 50,
        if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
      },
    );
    final list = (res.data?['data'] as List<dynamic>?) ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(AttendeeProfile.fromJson)
        .toList();
  }

  Future<void> inviteAttendee(
    String eventId,
    Map<String, dynamic> payload,
  ) async {
    await _client.dio.post<dynamic>(
      ApiEndpoints.inviteAttendee(eventId),
      data: payload,
    );
  }

  Future<List<AnnouncementItem>> getAnnouncements(String eventId) async {
    final res = await _client.dio.get<dynamic>(
      ApiEndpoints.eventAnnouncements(eventId),
      queryParameters: {'page': 1, 'pageSize': 50},
    );
    final raw = res.data;
    final list = raw is Map<String, dynamic>
        ? (raw['data'] as List<dynamic>? ?? const [])
        : (raw is List<dynamic> ? raw : const []);
    return list
        .whereType<Map<String, dynamic>>()
        .map(AnnouncementItem.fromJson)
        .toList();
  }

  Future<AnnouncementItem> createAnnouncement({
    required String eventId,
    required String title,
    required String body,
    String? linkUrl,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.eventAnnouncements(eventId),
      data: {
        'title': title.trim(),
        'body': body.trim(),
        if (linkUrl != null && linkUrl.trim().isNotEmpty)
          'linkUrl': linkUrl.trim(),
      },
    );
    return AnnouncementItem.fromJson(res.data ?? const {});
  }

  Future<List<Map<String, dynamic>>> getEventActivity(String eventId) async {
    final res = await _client.dio.get<dynamic>(
      ApiEndpoints.organiserEventActivity(eventId),
      queryParameters: {'page': 1, 'pageSize': 30},
    );
    final raw = res.data;
    final list = raw is Map<String, dynamic>
        ? (raw['data'] as List<dynamic>? ?? const [])
        : (raw is List<dynamic> ? raw : const []);
    return list.whereType<Map<String, dynamic>>().toList();
  }

  Future<OrganiserProfile> getProfile() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.organiserProfile,
    );
    return OrganiserProfile.fromJson(res.data ?? const {});
  }

  Future<OrganiserProfile> updateProfile(Map<String, dynamic> payload) async {
    final res = await _client.dio.patch<Map<String, dynamic>>(
      ApiEndpoints.organiserProfile,
      data: payload,
    );
    return OrganiserProfile.fromJson(res.data ?? const {});
  }

  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    await _client.dio.patch<dynamic>(
      ApiEndpoints.organiserPassword,
      data: {
        'currentPassword': currentPassword,
        'newPassword': newPassword,
      },
    );
  }

  Future<OrganiserSettings> getSettings() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.organiserSettings,
    );
    return OrganiserSettings.fromJson(res.data ?? const {});
  }

  Future<OrganiserSettings> updateSettings(Map<String, dynamic> payload) async {
    final res = await _client.dio.patch<Map<String, dynamic>>(
      ApiEndpoints.organiserSettings,
      data: payload,
    );
    return OrganiserSettings.fromJson(res.data ?? const {});
  }

  Future<List<SupportTicket>> getMySupportTickets() async {
    final res = await _client.dio.get<dynamic>(
      ApiEndpoints.supportTickets,
      queryParameters: {'page': 1, 'pageSize': 30},
    );
    final raw = res.data;
    final list = raw is Map<String, dynamic>
        ? (raw['data'] as List<dynamic>? ?? const [])
        : (raw is List<dynamic> ? raw : const []);
    return list
        .whereType<Map<String, dynamic>>()
        .map(SupportTicket.fromJson)
        .toList();
  }

  Future<SupportTicket> createSupportTicket({
    required String subject,
    required String description,
    required String category,
  }) async {
    final res = await _client.dio.post<Map<String, dynamic>>(
      ApiEndpoints.supportTickets,
      data: {
        'subject': subject.trim(),
        'description': description.trim(),
        'category': category,
      },
    );
    return SupportTicket.fromJson(res.data ?? const {});
  }
}

final organiserServiceProvider = Provider<OrganiserService>((ref) {
  return OrganiserService(ref.watch(apiClientProvider));
});
