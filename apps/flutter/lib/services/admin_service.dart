import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/network/api_client.dart';
import '../core/network/api_endpoints.dart';
import '../models/admin_models.dart';
import '../models/event_models.dart';

class AdminService {
  final ApiClient _client;

  AdminService(this._client);

  Future<PlatformAnalytics> getAnalytics() async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.adminAnalytics,
    );
    return PlatformAnalytics.fromJson(res.data ?? const {});
  }

  Future<List<AdminOrganiser>> listOrganisers({
    int page = 1,
    int pageSize = 50,
  }) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.adminOrganisers,
      queryParameters: {'page': page, 'pageSize': pageSize},
    );
    final list = (res.data?['data'] as List<dynamic>?) ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(AdminOrganiser.fromJson)
        .toList();
  }

  Future<void> suspendOrganiser(String organiserId) async {
    await _client.dio.patch<dynamic>(
      ApiEndpoints.adminSuspendOrganiser(organiserId),
    );
  }

  Future<void> reactivateOrganiser(String organiserId) async {
    await _client.dio.patch<dynamic>(
      ApiEndpoints.adminReactivateOrganiser(organiserId),
    );
  }

  Future<List<VimsEvent>> listEvents({
    String? status,
    String? search,
    int page = 1,
    int pageSize = 50,
  }) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.adminEvents,
      queryParameters: {
        'page': page,
        'pageSize': pageSize,
        if (status != null && status.isNotEmpty && status != 'ALL')
          'status': status,
        if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
      },
    );
    final list = (res.data?['data'] as List<dynamic>?) ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(VimsEvent.fromJson)
        .toList();
  }

  Future<void> deleteEvent(String eventId) async {
    await _client.dio.delete<dynamic>(ApiEndpoints.adminEventDetail(eventId));
  }

  Future<List<DeletionRequestItem>> listDeletionRequests({
    int page = 1,
    int pageSize = 50,
  }) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.adminDeletionRequests,
      queryParameters: {'page': page, 'pageSize': pageSize},
    );
    final list = (res.data?['data'] as List<dynamic>?) ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(DeletionRequestItem.fromJson)
        .toList();
  }

  Future<void> approveDeletionRequest(String id) async {
    await _client.dio.patch<dynamic>(ApiEndpoints.adminApproveDeletion(id));
  }

  Future<void> rejectDeletionRequest(String id, String reason) async {
    await _client.dio.patch<dynamic>(
      ApiEndpoints.adminRejectDeletion(id),
      data: {'reason': reason.trim()},
    );
  }

  Future<List<SupportTicket>> listSupportTickets({
    String? status,
    String? search,
    int page = 1,
    int pageSize = 50,
  }) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.adminSupportTickets,
      queryParameters: {
        'page': page,
        'pageSize': pageSize,
        if (status != null && status.isNotEmpty && status != 'ALL')
          'status': status,
        if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
      },
    );
    final list = (res.data?['data'] as List<dynamic>?) ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(SupportTicket.fromJson)
        .toList();
  }

  Future<void> updateSupportTicket(
    String id, {
    String? status,
    String? priority,
    String? adminNote,
  }) async {
    await _client.dio.patch<dynamic>(
      ApiEndpoints.adminSupportTicketDetail(id),
      data: {
        if (status != null) 'status': status,
        if (priority != null) 'priority': priority,
        if (adminNote != null) 'adminNote': adminNote,
      },
    );
  }

  Future<List<AuditLogEntry>> listAuditLog({
    String? action,
    String? entityType,
    int page = 1,
    int pageSize = 50,
  }) async {
    final res = await _client.dio.get<Map<String, dynamic>>(
      ApiEndpoints.adminAuditLog,
      queryParameters: {
        'page': page,
        'pageSize': pageSize,
        if (action != null && action.trim().isNotEmpty) 'action': action.trim(),
        if (entityType != null && entityType.trim().isNotEmpty)
          'entityType': entityType.trim(),
      },
    );
    final list = (res.data?['data'] as List<dynamic>?) ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(AuditLogEntry.fromJson)
        .toList();
  }
}

final adminServiceProvider = Provider<AdminService>((ref) {
  return AdminService(ref.watch(apiClientProvider));
});
