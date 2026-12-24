List<String> _parseStringList(dynamic value) {
  if (value is List) {
    return value.map((e) => e.toString()).where((e) => e.isNotEmpty).toList();
  }
  return const [];
}

class AttendeeProfile {
  final String id;
  final String eventId;
  final String firstName;
  final String lastName;
  final String email;
  final String phone;
  final int? age;
  final String? sex;
  final String designation;
  final String company;
  final String? occupation;
  final String businessType;
  final String industry;
  final List<String> services;
  final String city;
  final String? address;
  final String? companySize;
  final List<String> tags;
  final List<String> networkingGoals;
  final List<String> interestedIn;
  final String? linkedinUrl;
  final String? websiteUrl;
  final String? twitterHandle;
  final String? profilePhotoUrl;
  final String? companyLogoUrl;
  final bool isPaused;
  final bool profileCompleted;
  final String? eventName;
  final String? connectionStatus;
  final String? connectionId;
  final int profileViewCount;
  final int cardShareCount;
  final int qrScanCount;

  const AttendeeProfile({
    required this.id,
    required this.eventId,
    required this.firstName,
    required this.lastName,
    required this.email,
    required this.phone,
    this.age,
    this.sex,
    required this.designation,
    required this.company,
    this.occupation,
    required this.businessType,
    required this.industry,
    required this.services,
    required this.city,
    this.address,
    this.companySize,
    required this.tags,
    required this.networkingGoals,
    required this.interestedIn,
    this.linkedinUrl,
    this.websiteUrl,
    this.twitterHandle,
    this.profilePhotoUrl,
    this.companyLogoUrl,
    required this.isPaused,
    required this.profileCompleted,
    this.eventName,
    this.connectionStatus,
    this.connectionId,
    this.profileViewCount = 0,
    this.cardShareCount = 0,
    this.qrScanCount = 0,
  });

  String get fullName {
    final full = '$firstName $lastName'.trim();
    return full.isNotEmpty ? full : email.split('@').first;
  }

  String get initials {
    final f = firstName.isNotEmpty ? firstName[0] : '';
    final l = lastName.isNotEmpty ? lastName[0] : '';
    final res = '$f$l'.toUpperCase();
    return res.isNotEmpty ? res : (email.isNotEmpty ? email[0].toUpperCase() : 'A');
  }

  int get completenessPercent {
    final fields = [
      firstName,
      lastName,
      email,
      phone,
      designation,
      company,
      industry,
      city,
      profilePhotoUrl,
      occupation,
      businessType,
    ];
    final filled = fields.where((v) => v != null && v.trim().isNotEmpty).length;
    return ((filled / fields.length) * 100).round();
  }

  factory AttendeeProfile.fromJson(Map<String, dynamic> json) {
    final eventObj = json['event'] as Map<String, dynamic>?;
    return AttendeeProfile(
      id: (json['id'] ?? '') as String,
      eventId: (json['eventId'] ?? eventObj?['id'] ?? '') as String,
      firstName: (json['firstName'] ?? '') as String,
      lastName: (json['lastName'] ?? '') as String,
      email: (json['email'] ?? '') as String,
      phone: (json['phone'] ?? '') as String,
      age: (json['age'] as num?)?.toInt(),
      sex: json['sex'] as String?,
      designation: (json['designation'] ?? '') as String,
      company: (json['company'] ?? '') as String,
      occupation: json['occupation'] as String?,
      businessType: (json['businessType'] ?? '') as String,
      industry: (json['industry'] ?? '') as String,
      services: _parseStringList(json['services']),
      city: (json['city'] ?? '') as String,
      address: json['address'] as String?,
      companySize: json['companySize'] as String?,
      tags: _parseStringList(json['tags']),
      networkingGoals: _parseStringList(json['networkingGoals']),
      interestedIn: _parseStringList(json['interestedIn']),
      linkedinUrl: json['linkedinUrl'] as String?,
      websiteUrl: json['websiteUrl'] as String?,
      twitterHandle: json['twitterHandle'] as String?,
      profilePhotoUrl: json['profilePhotoUrl'] as String?,
      companyLogoUrl: json['companyLogoUrl'] as String?,
      isPaused: (json['isPaused'] as bool?) ?? false,
      profileCompleted: (json['profileCompleted'] as bool?) ?? false,
      eventName: eventObj?['name'] as String?,
      connectionStatus: json['connectionStatus'] as String?,
      connectionId: json['connectionId'] as String?,
      profileViewCount: (json['profileViewCount'] as num?)?.toInt() ?? 0,
      cardShareCount: (json['cardShareCount'] as num?)?.toInt() ?? 0,
      qrScanCount: (json['qrScanCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class ProfileStatus {
  final bool profileCompleted;
  final int currentStep;
  final List<String> completedSteps;
  final int completenessPercent;
  final List<String> missingFields;
  final int profileViewCount;
  final int cardShareCount;
  final int qrScanCount;

  const ProfileStatus({
    required this.profileCompleted,
    required this.currentStep,
    required this.completedSteps,
    required this.completenessPercent,
    required this.missingFields,
    required this.profileViewCount,
    required this.cardShareCount,
    required this.qrScanCount,
  });

  factory ProfileStatus.fromJson(Map<String, dynamic> json) {
    return ProfileStatus(
      profileCompleted: (json['profileCompleted'] as bool?) ?? false,
      currentStep: (json['currentStep'] as num?)?.toInt() ?? 1,
      completedSteps: _parseStringList(json['completedSteps']),
      completenessPercent: (json['completenessPercent'] as num?)?.toInt() ?? 0,
      missingFields: _parseStringList(json['missingFields']),
      profileViewCount: (json['profileViewCount'] as num?)?.toInt() ?? 0,
      cardShareCount: (json['cardShareCount'] as num?)?.toInt() ?? 0,
      qrScanCount: (json['qrScanCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class PublicAttendeeCard {
  final String id;
  final String firstName;
  final String lastName;
  final String designation;
  final String company;
  final String businessType;
  final String industry;
  final String city;
  final List<String> services;
  final String? profilePhotoUrl;
  final String? companyLogoUrl;
  final String? connectionStatus;
  final String? email;
  final String? phone;
  final String? address;

  const PublicAttendeeCard({
    required this.id,
    required this.firstName,
    required this.lastName,
    required this.designation,
    required this.company,
    required this.businessType,
    this.industry = '',
    required this.city,
    required this.services,
    this.profilePhotoUrl,
    this.companyLogoUrl,
    this.connectionStatus,
    this.email,
    this.phone,
    this.address,
  });

  String get fullName {
    final full = '$firstName $lastName'.trim();
    return full.isNotEmpty ? full : 'Attendee';
  }

  String get initials {
    final f = firstName.isNotEmpty ? firstName[0] : '';
    final l = lastName.isNotEmpty ? lastName[0] : '';
    final res = '$f$l'.toUpperCase();
    return res.isNotEmpty ? res : 'A';
  }

  factory PublicAttendeeCard.fromJson(Map<String, dynamic> json) {
    return PublicAttendeeCard(
      id: (json['id'] ?? '') as String,
      firstName: (json['firstName'] ?? '') as String,
      lastName: (json['lastName'] ?? '') as String,
      designation: (json['designation'] ?? '') as String,
      company: (json['company'] ?? '') as String,
      businessType: (json['businessType'] ?? '') as String,
      industry: (json['industry'] ?? '') as String,
      city: (json['city'] ?? '') as String,
      services: _parseStringList(json['services']),
      profilePhotoUrl: json['profilePhotoUrl'] as String?,
      companyLogoUrl: json['companyLogoUrl'] as String?,
      connectionStatus: json['connectionStatus'] as String?,
      email: json['email'] as String?,
      phone: json['phone'] as String?,
      address: json['address'] as String?,
    );
  }
}

class AcceptedConnection {
  final String connectionId;
  final String? connectedAt;
  final PublicAttendeeCard attendee;

  const AcceptedConnection({
    required this.connectionId,
    this.connectedAt,
    required this.attendee,
  });

  factory AcceptedConnection.fromJson(Map<String, dynamic> json) {
    return AcceptedConnection(
      connectionId: (json['connectionId'] ?? json['id'] ?? '') as String,
      connectedAt: json['connectedAt'] as String?,
      attendee: PublicAttendeeCard.fromJson(
        (json['attendee'] as Map<String, dynamic>?) ?? const {},
      ),
    );
  }
}

class PendingConnectionRequest {
  final String connectionId;
  final String? message;
  final String? requestedAt;
  final PublicAttendeeCard sender;

  const PendingConnectionRequest({
    required this.connectionId,
    this.message,
    this.requestedAt,
    required this.sender,
  });

  factory PendingConnectionRequest.fromJson(Map<String, dynamic> json) {
    return PendingConnectionRequest(
      connectionId: (json['connectionId'] ?? json['id'] ?? '') as String,
      message: json['message'] as String?,
      requestedAt: json['requestedAt'] as String?,
      sender: PublicAttendeeCard.fromJson(
        (json['sender'] as Map<String, dynamic>?) ?? const {},
      ),
    );
  }
}

class SuggestionItem {
  final PublicAttendeeCard attendee;
  final double score;
  final List<String> reasons;

  const SuggestionItem({
    required this.attendee,
    required this.score,
    required this.reasons,
  });

  int get matchPercent => score <= 1 ? (score * 100).round() : score.round();

  factory SuggestionItem.fromJson(Map<String, dynamic> json) {
    return SuggestionItem(
      attendee: PublicAttendeeCard.fromJson(
        (json['attendee'] as Map<String, dynamic>?) ?? const {},
      ),
      score: (json['score'] as num?)?.toDouble() ?? 0,
      reasons: _parseStringList(json['reasons']),
    );
  }
}

class RecentViewer {
  final String id;
  final String firstName;
  final String lastName;
  final String? profilePhotoUrl;

  const RecentViewer({
    required this.id,
    required this.firstName,
    required this.lastName,
    this.profilePhotoUrl,
  });

  String get fullName => '$firstName $lastName'.trim();
  String get initials =>
      '${firstName.isNotEmpty ? firstName[0] : ''}${lastName.isNotEmpty ? lastName[0] : ''}'
          .toUpperCase();

  factory RecentViewer.fromJson(Map<String, dynamic> json) {
    return RecentViewer(
      id: (json['id'] ?? '') as String,
      firstName: (json['firstName'] ?? '') as String,
      lastName: (json['lastName'] ?? '') as String,
      profilePhotoUrl: json['profilePhotoUrl'] as String?,
    );
  }
}

class NetworkingAnalytics {
  final int connectionsTotal;
  final int connectionsThisWeek;
  final int connectionsPending;
  final int profileViewsTotal;
  final int profileViewsThisWeek;
  final List<RecentViewer> recentViewers;
  final int cardSharesTotal;
  final int cardSharesThisWeek;
  final int qrScansTotal;
  final int qrScansThisWeek;
  final int networkingScore;
  final String engagementTrend;

  const NetworkingAnalytics({
    this.connectionsTotal = 0,
    this.connectionsThisWeek = 0,
    this.connectionsPending = 0,
    this.profileViewsTotal = 0,
    this.profileViewsThisWeek = 0,
    this.recentViewers = const [],
    this.cardSharesTotal = 0,
    this.cardSharesThisWeek = 0,
    this.qrScansTotal = 0,
    this.qrScansThisWeek = 0,
    this.networkingScore = 0,
    this.engagementTrend = 'flat',
  });

  factory NetworkingAnalytics.fromJson(Map<String, dynamic> json) {
    final conn = (json['connections'] as Map<String, dynamic>?) ?? const {};
    final views = (json['profileViews'] as Map<String, dynamic>?) ?? const {};
    final shares = (json['cardShares'] as Map<String, dynamic>?) ?? const {};
    final scans = (json['qrScans'] as Map<String, dynamic>?) ?? const {};
    final viewersRaw = (views['recentViewers'] as List?) ?? const [];

    return NetworkingAnalytics(
      connectionsTotal: (conn['total'] as num?)?.toInt() ?? 0,
      connectionsThisWeek: (conn['thisWeek'] as num?)?.toInt() ?? 0,
      connectionsPending: (conn['pending'] as num?)?.toInt() ?? 0,
      profileViewsTotal: (views['total'] as num?)?.toInt() ?? 0,
      profileViewsThisWeek: (views['thisWeek'] as num?)?.toInt() ?? 0,
      recentViewers: viewersRaw
          .whereType<Map<String, dynamic>>()
          .map(RecentViewer.fromJson)
          .toList(),
      cardSharesTotal: (shares['total'] as num?)?.toInt() ?? 0,
      cardSharesThisWeek: (shares['thisWeek'] as num?)?.toInt() ?? 0,
      qrScansTotal: (scans['total'] as num?)?.toInt() ?? 0,
      qrScansThisWeek: (scans['thisWeek'] as num?)?.toInt() ?? 0,
      networkingScore: (json['networkingScore'] as num?)?.toInt() ?? 0,
      engagementTrend: (json['engagementTrend'] ?? 'flat') as String,
    );
  }
}

class NotificationItem {
  final String id;
  final String eventType;
  final String title;
  final String body;
  final bool isRead;
  final String? relatedEntityId;
  final String createdAt;

  const NotificationItem({
    required this.id,
    required this.eventType,
    required this.title,
    required this.body,
    required this.isRead,
    this.relatedEntityId,
    required this.createdAt,
  });

  factory NotificationItem.fromJson(Map<String, dynamic> json) {
    return NotificationItem(
      id: (json['id'] ?? '') as String,
      eventType: (json['eventType'] ?? '') as String,
      title: (json['title'] ?? '') as String,
      body: (json['body'] ?? '') as String,
      isRead: (json['isRead'] as bool?) ?? false,
      relatedEntityId: json['relatedEntityId'] as String?,
      createdAt: (json['createdAt'] ?? '') as String,
    );
  }
}

class ActivityItem {
  final String id;
  final String type;
  final Map<String, dynamic> metadata;
  final String createdAt;

  const ActivityItem({
    required this.id,
    required this.type,
    required this.metadata,
    required this.createdAt,
  });

  String get humanLabel {
    switch (type) {
      case 'connection_made':
        return 'New connection made';
      case 'card_shared':
        final method = metadata['method'] ?? 'link';
        return 'Shared digital card via $method';
      case 'profile_viewed':
        final name = metadata['targetName'] ?? 'an attendee';
        return 'Viewed $name\'s profile';
      case 'profile_completed':
        return 'Completed networking profile';
      case 'note_added':
        return 'Added a connection note';
      default:
        return type.replaceAll('_', ' ');
    }
  }

  factory ActivityItem.fromJson(Map<String, dynamic> json) {
    return ActivityItem(
      id: (json['id'] ?? '') as String,
      type: (json['type'] ?? '') as String,
      metadata: (json['metadata'] as Map<String, dynamic>?) ?? const {},
      createdAt: (json['createdAt'] ?? '') as String,
    );
  }
}
