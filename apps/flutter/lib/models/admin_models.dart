class PlatformAnalytics {
  final int totalOrganisers;
  final int activeOrganisers;
  final int totalEvents;
  final int publishedEvents;
  final int draftEvents;
  final int totalAttendees;
  final int totalConnections;

  const PlatformAnalytics({
    this.totalOrganisers = 0,
    this.activeOrganisers = 0,
    this.totalEvents = 0,
    this.publishedEvents = 0,
    this.draftEvents = 0,
    this.totalAttendees = 0,
    this.totalConnections = 0,
  });

  factory PlatformAnalytics.fromJson(Map<String, dynamic> json) {
    return PlatformAnalytics(
      totalOrganisers: (json['totalOrganisers'] as num?)?.toInt() ?? 0,
      activeOrganisers: (json['activeOrganisers'] as num?)?.toInt() ?? 0,
      totalEvents: (json['totalEvents'] as num?)?.toInt() ?? 0,
      publishedEvents: (json['publishedEvents'] as num?)?.toInt() ?? 0,
      draftEvents: (json['draftEvents'] as num?)?.toInt() ?? 0,
      totalAttendees: (json['totalAttendees'] as num?)?.toInt() ?? 0,
      totalConnections: (json['totalConnections'] as num?)?.toInt() ?? 0,
    );
  }
}

class AdminOrganiser {
  final String id;
  final String name;
  final String organisation;
  final String email;
  final String mobile;
  final String status;
  final String? emailVerifiedAt;
  final String createdAt;
  final int eventCount;

  const AdminOrganiser({
    required this.id,
    required this.name,
    required this.organisation,
    required this.email,
    this.mobile = '',
    required this.status,
    this.emailVerifiedAt,
    required this.createdAt,
    this.eventCount = 0,
  });

  factory AdminOrganiser.fromJson(Map<String, dynamic> json) {
    final count = json['_count'] as Map<String, dynamic>?;
    return AdminOrganiser(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      organisation: (json['organisation'] ?? '') as String,
      email: (json['email'] ?? '') as String,
      mobile: (json['mobile'] ?? '') as String,
      status: (json['status'] ?? 'ACTIVE') as String,
      emailVerifiedAt: json['emailVerifiedAt'] as String?,
      createdAt: (json['createdAt'] ?? '') as String,
      eventCount: (count?['events'] as num?)?.toInt() ?? 0,
    );
  }
}

class DeletionRequestItem {
  final String id;
  final String attendeeId;
  final String? attendeeEmail;
  final String? attendeeName;
  final String? eventName;
  final String status;
  final String? reason;
  final String? rejectionReason;
  final String createdAt;

  const DeletionRequestItem({
    required this.id,
    required this.attendeeId,
    this.attendeeEmail,
    this.attendeeName,
    this.eventName,
    required this.status,
    this.reason,
    this.rejectionReason,
    required this.createdAt,
  });

  factory DeletionRequestItem.fromJson(Map<String, dynamic> json) {
    final attendee = json['attendee'] as Map<String, dynamic>?;
    final event = attendee?['event'] as Map<String, dynamic>?;
    final fn = (attendee?['firstName'] ?? '') as String;
    final ln = (attendee?['lastName'] ?? '') as String;
    final full = '$fn $ln'.trim();
    return DeletionRequestItem(
      id: (json['id'] ?? '') as String,
      attendeeId: (json['attendeeId'] ?? '') as String,
      attendeeEmail: attendee?['email'] as String?,
      attendeeName: full.isNotEmpty ? full : null,
      eventName: event?['name'] as String?,
      status: (json['status'] ?? 'PENDING') as String,
      reason: json['reason'] as String?,
      rejectionReason: json['rejectionReason'] as String?,
      createdAt: (json['createdAt'] ?? '') as String,
    );
  }
}

class AuditLogEntry {
  final String id;
  final String action;
  final String entityType;
  final String entityId;
  final String? actorId;
  final String? actorRole;
  final String? ipAddress;
  final Map<String, dynamic> metadata;
  final String createdAt;

  const AuditLogEntry({
    required this.id,
    required this.action,
    required this.entityType,
    required this.entityId,
    this.actorId,
    this.actorRole,
    this.ipAddress,
    this.metadata = const {},
    required this.createdAt,
  });

  factory AuditLogEntry.fromJson(Map<String, dynamic> json) {
    return AuditLogEntry(
      id: (json['id'] ?? '') as String,
      action: (json['action'] ?? '') as String,
      entityType: (json['entityType'] ?? '') as String,
      entityId: (json['entityId'] ?? '') as String,
      actorId: json['actorId'] as String?,
      actorRole: json['actorRole'] as String?,
      ipAddress: json['ipAddress'] as String?,
      metadata: (json['metadata'] as Map<String, dynamic>?) ?? const {},
      createdAt: (json['createdAt'] ?? '') as String,
    );
  }
}
