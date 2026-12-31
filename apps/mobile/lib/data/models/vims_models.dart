class VimsUserSession {
  final String token;
  final String role; // attendee | organiser | super_admin
  final String email;
  final String name;
  final String? eventId;
  final String? eventSlug;

  const VimsUserSession({
    required this.token,
    required this.role,
    required this.email,
    required this.name,
    this.eventId,
    this.eventSlug,
  });

  Map<String, dynamic> toJson() => {
        'token': token,
        'role': role,
        'email': email,
        'name': name,
        'eventId': eventId,
        'eventSlug': eventSlug,
      };

  factory VimsUserSession.fromJson(Map<String, dynamic> j) => VimsUserSession(
        token: (j['token'] ?? '').toString(),
        role: (j['role'] ?? 'attendee').toString(),
        email: (j['email'] ?? '').toString(),
        name: (j['name'] ?? '').toString(),
        eventId: j['eventId']?.toString(),
        eventSlug: j['eventSlug']?.toString(),
      );
}

class AttendeeProfile {
  final String id;
  final String eventId;
  final String firstName;
  final String lastName;
  final String email;
  final String phone;
  final String designation;
  final String company;
  final String industry;
  final String city;
  final String eventName;
  final String eventSlug;
  final String eventVenue;
  final bool profileCompleted;
  final bool isPaused;
  final String websiteUrl;
  final String linkedinUrl;

  const AttendeeProfile({
    required this.id,
    required this.eventId,
    required this.firstName,
    required this.lastName,
    required this.email,
    required this.phone,
    required this.designation,
    required this.company,
    required this.industry,
    required this.city,
    required this.eventName,
    required this.eventSlug,
    required this.eventVenue,
    required this.profileCompleted,
    this.isPaused = false,
    this.websiteUrl = '',
    this.linkedinUrl = '',
  });

  String get fullName => '$firstName $lastName'.trim();

  String get initials {
    final parts = fullName.split(RegExp(r'\s+')).where((s) => s.isNotEmpty).toList();
    if (parts.isEmpty) return 'M';
    return parts.map((s) => s[0]).take(2).join().toUpperCase();
  }

  int get completenessPercent {
    final fields = [firstName, lastName, email, phone, designation, company, industry, city];
    final filled = fields.where((s) => s.trim().isNotEmpty).length;
    return ((filled / fields.length) * 100).round();
  }

  factory AttendeeProfile.fromJson(Map<String, dynamic> j) {
    final ev = (j['event'] as Map<String, dynamic>?) ?? const {};
    return AttendeeProfile(
      id: (j['id'] ?? '').toString(),
      eventId: (j['eventId'] ?? ev['id'] ?? '').toString(),
      firstName: (j['firstName'] ?? '').toString(),
      lastName: (j['lastName'] ?? '').toString(),
      email: (j['email'] ?? '').toString(),
      phone: (j['phone'] ?? '').toString(),
      designation: (j['designation'] ?? '').toString(),
      company: (j['company'] ?? '').toString(),
      industry: (j['industry'] ?? '').toString(),
      city: (j['city'] ?? '').toString(),
      eventName: (ev['name'] ?? 'VIMS TechSummit 2026').toString(),
      eventSlug: (ev['slug'] ?? 'techsummit-2026-demo').toString(),
      eventVenue: (ev['venue'] ?? '').toString(),
      profileCompleted: j['profileCompleted'] == true,
      isPaused: j['isPaused'] == true,
      websiteUrl: (j['websiteUrl'] ?? '').toString(),
      linkedinUrl: (j['linkedinUrl'] ?? '').toString(),
    );
  }
}

class HistoryEventItem {
  final String eventId;
  final String name;
  final String slug;
  final String venue;
  final bool isLive;
  final int memberCount;

  const HistoryEventItem({
    required this.eventId,
    required this.name,
    required this.slug,
    required this.venue,
    required this.isLive,
    required this.memberCount,
  });

  factory HistoryEventItem.fromJson(Map<String, dynamic> j) => HistoryEventItem(
        eventId: (j['eventId'] ?? j['id'] ?? '').toString(),
        name: (j['name'] ?? '').toString(),
        slug: (j['slug'] ?? '').toString(),
        venue: (j['venue'] ?? '').toString(),
        isLive: j['isLive'] == true,
        memberCount: (j['memberCount'] as num?)?.toInt() ?? 0,
      );
}

class LiveAnnouncement {
  final String id;
  final String title;
  final String body;
  final String sentAt;

  const LiveAnnouncement({
    required this.id,
    required this.title,
    required this.body,
    required this.sentAt,
  });

  factory LiveAnnouncement.fromJson(Map<String, dynamic> j) => LiveAnnouncement(
        id: (j['id'] ?? '').toString(),
        title: (j['title'] ?? '').toString(),
        body: (j['body'] ?? '').toString(),
        sentAt: (j['sentAt'] ?? '').toString(),
      );
}

class ConnectionSummary {
  final String id;
  final String peerId;
  final String fullName;
  final String designation;
  final String company;
  final String phone;
  final String email;
  final String city;
  final String industry;
  final String address;
  final String websiteUrl;
  final String linkedinUrl;
  final String eventName;
  final String status;
  final bool isIncoming;
  final bool isLiveEvent;

  const ConnectionSummary({
    required this.id,
    required this.peerId,
    required this.fullName,
    required this.designation,
    required this.company,
    required this.phone,
    required this.email,
    this.city = '',
    this.industry = '',
    this.address = '',
    this.websiteUrl = '',
    this.linkedinUrl = '',
    required this.eventName,
    required this.status,
    required this.isIncoming,
    required this.isLiveEvent,
  });

  String get initials {
    final parts = fullName.split(RegExp(r'\s+')).where((s) => s.isNotEmpty).toList();
    if (parts.isEmpty) return 'M';
    return parts.map((s) => s[0]).take(2).join().toUpperCase();
  }

  factory ConnectionSummary.fromJson(Map<String, dynamic> j) => ConnectionSummary(
        id: (j['id'] ?? '').toString(),
        peerId: (j['peerId'] ?? '').toString(),
        fullName: (j['fullName'] ?? '').toString(),
        designation: (j['designation'] ?? '').toString(),
        company: (j['company'] ?? '').toString(),
        phone: (j['phone'] ?? '').toString(),
        email: (j['email'] ?? '').toString(),
        city: (j['city'] ?? '').toString(),
        industry: (j['industry'] ?? '').toString(),
        address: (j['address'] ?? '').toString(),
        websiteUrl: (j['websiteUrl'] ?? '').toString(),
        linkedinUrl: (j['linkedinUrl'] ?? '').toString(),
        eventName: (j['eventName'] ?? '').toString(),
        status: (j['status'] ?? 'ACCEPTED').toString(),
        isIncoming: j['isIncoming'] == true,
        isLiveEvent: j['isLiveEvent'] != false,
      );
}

class PublicEventSummary {
  final String id;
  final String slug;
  final String name;
  final String description;
  final String startAt;
  final String endAt;
  final String venue;
  final String status;
  final String organiserName;
  final String organisation;
  final int attendeeCount;
  final int? capacity;
  final int? spotsRemaining;
  final bool isFull;
  final String? registrationUrl;

  const PublicEventSummary({
    required this.id,
    required this.slug,
    required this.name,
    required this.description,
    required this.startAt,
    required this.endAt,
    required this.venue,
    required this.status,
    required this.organiserName,
    required this.organisation,
    required this.attendeeCount,
    this.capacity,
    this.spotsRemaining,
    required this.isFull,
    this.registrationUrl,
  });

  factory PublicEventSummary.fromJson(Map<String, dynamic> j) => PublicEventSummary(
        id: (j['id'] ?? '').toString(),
        slug: (j['slug'] ?? '').toString(),
        name: (j['name'] ?? '').toString(),
        description: (j['description'] ?? '').toString(),
        startAt: (j['startAt'] ?? '').toString(),
        endAt: (j['endAt'] ?? '').toString(),
        venue: (j['venue'] ?? '').toString(),
        status: (j['status'] ?? 'PUBLISHED').toString(),
        organiserName: (j['organiserName'] ?? '').toString(),
        organisation: (j['organisation'] ?? '').toString(),
        attendeeCount: (j['attendeeCount'] as num?)?.toInt() ?? 0,
        capacity: (j['capacity'] as num?)?.toInt(),
        spotsRemaining: (j['spotsRemaining'] as num?)?.toInt(),
        isFull: j['isFull'] == true,
        registrationUrl: j['registrationUrl']?.toString(),
      );
}

class AttendeeHistory {
  final bool isReturningUser;
  final int totalEvents;
  final int pastEvents;
  final int totalConnections;
  final int totalProfileViews;
  final int totalCardShares;
  final int totalQrScans;
  final List<HistoryEventItem> events;
  final List<ConnectionSummary> connections;
  final List<LiveAnnouncement> liveAnnouncements;

  const AttendeeHistory({
    required this.isReturningUser,
    required this.totalEvents,
    required this.pastEvents,
    required this.totalConnections,
    required this.totalProfileViews,
    required this.totalCardShares,
    required this.totalQrScans,
    required this.events,
    required this.connections,
    required this.liveAnnouncements,
  });

  factory AttendeeHistory.fromJson(Map<String, dynamic> j) {
    final stats = (j['lifetimeStats'] as Map<String, dynamic>?) ?? const {};
    return AttendeeHistory(
      isReturningUser: j['isReturningUser'] == true,
      totalEvents: (stats['totalEvents'] as num?)?.toInt() ?? 1,
      pastEvents: (stats['pastEvents'] as num?)?.toInt() ?? 0,
      totalConnections: (stats['totalConnections'] as num?)?.toInt() ?? 0,
      totalProfileViews: (stats['totalProfileViews'] as num?)?.toInt() ?? 0,
      totalCardShares: (stats['totalCardShares'] as num?)?.toInt() ?? 0,
      totalQrScans: (stats['totalQrScans'] as num?)?.toInt() ?? 0,
      events: ((j['events'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(HistoryEventItem.fromJson)
          .toList(),
      connections: ((j['connections'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ConnectionSummary.fromJson)
          .toList(),
      liveAnnouncements: ((j['liveAnnouncements'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(LiveAnnouncement.fromJson)
          .toList(),
    );
  }
}

class DirectoryMember {
  final String id;
  final String fullName;
  final String designation;
  final String company;
  final String industry;
  final String city;
  final String phone;
  final String email;
  final String connectionStatus;

  const DirectoryMember({
    required this.id,
    required this.fullName,
    required this.designation,
    required this.company,
    required this.industry,
    required this.city,
    this.phone = '',
    this.email = '',
    required this.connectionStatus,
  });

  bool get isConnected => connectionStatus == 'ACCEPTED';

  String get initials {
    final parts = fullName.split(RegExp(r'\s+')).where((s) => s.isNotEmpty).toList();
    if (parts.isEmpty) return 'M';
    return parts.map((s) => s[0]).take(2).join().toUpperCase();
  }

  factory DirectoryMember.fromJson(Map<String, dynamic> j) => DirectoryMember(
        id: (j['id'] ?? '').toString(),
        fullName: (j['fullName'] ?? '').toString(),
        designation: (j['designation'] ?? '').toString(),
        company: (j['company'] ?? '').toString(),
        industry: (j['industry'] ?? '').toString(),
        city: (j['city'] ?? '').toString(),
        phone: (j['phone'] ?? '').toString(),
        email: (j['email'] ?? '').toString(),
        connectionStatus: (j['connectionStatus'] ?? 'NONE').toString(),
      );
}

class ScannedCardDraft {
  String? dbId;
  String name;
  String company;
  String designation;
  String phone;
  String email;
  String address;
  String websiteUrl;
  String linkedinUrl;
  String? previewBase64;

  ScannedCardDraft({
    this.dbId,
    this.name = '',
    this.company = '',
    this.designation = '',
    this.phone = '',
    this.email = '',
    this.address = '',
    this.websiteUrl = '',
    this.linkedinUrl = '',
    this.previewBase64,
  });

  String get phoneDisplayName {
    final n = name.trim();
    final c = company.trim();
    if (n.isNotEmpty && c.isNotEmpty && n.toLowerCase() != c.toLowerCase()) {
      return '$n ($c)';
    }
    return n.isNotEmpty ? n : (c.isNotEmpty ? c : 'Contact');
  }
}
