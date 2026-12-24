class VimsEvent {
  final String id;
  final String organiserId;
  final String slug;
  final String shortHash;
  final String name;
  final String description;
  final String startAt;
  final String endAt;
  final String venue;
  final String? venueMapUrl;
  final int? expectedCount;
  final String brandPrimary;
  final String brandSecondary;
  final String? brandLogoUrl;
  final String? bannerUrl;
  final String? qrUrl;
  final String status;
  final int attendeeCount;
  final int connectionCount;
  final String? organiserName;
  final String? organisation;

  const VimsEvent({
    required this.id,
    this.organiserId = '',
    this.slug = '',
    this.shortHash = '',
    required this.name,
    this.description = '',
    required this.startAt,
    this.endAt = '',
    required this.venue,
    this.venueMapUrl,
    this.expectedCount,
    this.brandPrimary = '#4F46E5',
    this.brandSecondary = '#818CF8',
    this.brandLogoUrl,
    this.bannerUrl,
    this.qrUrl,
    required this.status,
    this.attendeeCount = 0,
    this.connectionCount = 0,
    this.organiserName,
    this.organisation,
  });

  factory VimsEvent.fromJson(Map<String, dynamic> json) {
    final countObj = json['_count'] as Map<String, dynamic>?;
    final orgObj = json['organiser'] as Map<String, dynamic>?;
    return VimsEvent(
      id: (json['id'] ?? '') as String,
      organiserId: (json['organiserId'] ?? '') as String,
      slug: (json['slug'] ?? '') as String,
      shortHash: (json['shortHash'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      description: (json['description'] ?? '') as String,
      startAt: (json['startAt'] ?? '') as String,
      endAt: (json['endAt'] ?? '') as String,
      venue: (json['venue'] ?? '') as String,
      venueMapUrl: json['venueMapUrl'] as String?,
      expectedCount: (json['expectedCount'] as num?)?.toInt(),
      brandPrimary: (json['brandPrimary'] ?? '#4F46E5') as String,
      brandSecondary: (json['brandSecondary'] ?? '#818CF8') as String,
      brandLogoUrl: json['brandLogoUrl'] as String?,
      bannerUrl: json['bannerUrl'] as String?,
      qrUrl: json['qrUrl'] as String?,
      status: (json['status'] ?? 'DRAFT') as String,
      attendeeCount: (json['attendeeCount'] as num?)?.toInt() ??
          (countObj?['attendees'] as num?)?.toInt() ??
          0,
      connectionCount: (json['connectionCount'] as num?)?.toInt() ??
          (countObj?['connectionRequests'] as num?)?.toInt() ??
          0,
      organiserName: orgObj?['name'] as String?,
      organisation: orgObj?['organisation'] as String?,
    );
  }
}

class EventLiveStats {
  final int attendeeCount;
  final int connectionsSent;
  final int connectionsAccepted;
  final double acceptanceRate;
  final int activeUsers5m;

  const EventLiveStats({
    this.attendeeCount = 0,
    this.connectionsSent = 0,
    this.connectionsAccepted = 0,
    this.acceptanceRate = 0,
    this.activeUsers5m = 0,
  });

  factory EventLiveStats.fromJson(Map<String, dynamic> json) {
    return EventLiveStats(
      attendeeCount: (json['attendeeCount'] as num?)?.toInt() ?? 0,
      connectionsSent: (json['connectionsSent'] as num?)?.toInt() ?? 0,
      connectionsAccepted: (json['connectionsAccepted'] as num?)?.toInt() ?? 0,
      acceptanceRate: (json['acceptanceRate'] as num?)?.toDouble() ?? 0,
      activeUsers5m: (json['activeUsers5m'] as num?)?.toInt() ?? 0,
    );
  }
}

class AnnouncementItem {
  final String id;
  final String eventId;
  final String title;
  final String body;
  final String? linkUrl;
  final String sentAt;
  final int recipientCount;
  final int openedCount;

  const AnnouncementItem({
    required this.id,
    required this.eventId,
    required this.title,
    required this.body,
    this.linkUrl,
    required this.sentAt,
    this.recipientCount = 0,
    this.openedCount = 0,
  });

  factory AnnouncementItem.fromJson(Map<String, dynamic> json) {
    return AnnouncementItem(
      id: (json['id'] ?? '') as String,
      eventId: (json['eventId'] ?? '') as String,
      title: (json['title'] ?? '') as String,
      body: (json['body'] ?? '') as String,
      linkUrl: json['linkUrl'] as String?,
      sentAt: (json['sentAt'] ?? json['createdAt'] ?? '') as String,
      recipientCount: (json['recipientCount'] as num?)?.toInt() ?? 0,
      openedCount: (json['openedCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class OrganiserProfile {
  final String id;
  final String name;
  final String organisation;
  final String email;
  final String mobile;
  final String status;

  const OrganiserProfile({
    required this.id,
    required this.name,
    required this.organisation,
    required this.email,
    required this.mobile,
    required this.status,
  });

  factory OrganiserProfile.fromJson(Map<String, dynamic> json) {
    return OrganiserProfile(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      organisation: (json['organisation'] ?? '') as String,
      email: (json['email'] ?? '') as String,
      mobile: (json['mobile'] ?? '') as String,
      status: (json['status'] ?? 'ACTIVE') as String,
    );
  }
}

class OrganiserSettings {
  final String defaultBrandPrimary;
  final String defaultBrandSecondary;
  final String defaultMaxConnections;
  final bool defaultShowAddress;
  final bool defaultAllowVcard;
  final bool notifyAttendeeRegister;
  final bool notifyConnectionMilestone;
  final bool notifyAnnouncementDelivery;

  const OrganiserSettings({
    this.defaultBrandPrimary = '#4F46E5',
    this.defaultBrandSecondary = '#818CF8',
    this.defaultMaxConnections = '',
    this.defaultShowAddress = false,
    this.defaultAllowVcard = true,
    this.notifyAttendeeRegister = true,
    this.notifyConnectionMilestone = true,
    this.notifyAnnouncementDelivery = true,
  });

  factory OrganiserSettings.fromJson(Map<String, dynamic> json) {
    return OrganiserSettings(
      defaultBrandPrimary: (json['defaultBrandPrimary'] ?? '#4F46E5') as String,
      defaultBrandSecondary:
          (json['defaultBrandSecondary'] ?? '#818CF8') as String,
      defaultMaxConnections: (json['defaultMaxConnections'] ?? '').toString(),
      defaultShowAddress: (json['defaultShowAddress'] as bool?) ?? false,
      defaultAllowVcard: (json['defaultAllowVcard'] as bool?) ?? true,
      notifyAttendeeRegister:
          (json['notifyAttendeeRegister'] as bool?) ?? true,
      notifyConnectionMilestone:
          (json['notifyConnectionMilestone'] as bool?) ?? true,
      notifyAnnouncementDelivery:
          (json['notifyAnnouncementDelivery'] as bool?) ?? true,
    );
  }
}

class SupportTicket {
  final String id;
  final String subject;
  final String description;
  final String category;
  final String status;
  final String priority;
  final String? adminNote;
  final String createdAt;
  final String? organiserName;
  final String? organiserEmail;
  final String? organisation;

  const SupportTicket({
    required this.id,
    required this.subject,
    required this.description,
    required this.category,
    required this.status,
    required this.priority,
    this.adminNote,
    required this.createdAt,
    this.organiserName,
    this.organiserEmail,
    this.organisation,
  });

  factory SupportTicket.fromJson(Map<String, dynamic> json) {
    final org = json['organiser'] as Map<String, dynamic>?;
    return SupportTicket(
      id: (json['id'] ?? '') as String,
      subject: (json['subject'] ?? '') as String,
      description: (json['description'] ?? '') as String,
      category: (json['category'] ?? 'OTHER') as String,
      status: (json['status'] ?? 'OPEN') as String,
      priority: (json['priority'] ?? 'MEDIUM') as String,
      adminNote: json['adminNote'] as String?,
      createdAt: (json['createdAt'] ?? '') as String,
      organiserName: org?['name'] as String?,
      organiserEmail: org?['email'] as String?,
      organisation: org?['organisation'] as String?,
    );
  }
}
