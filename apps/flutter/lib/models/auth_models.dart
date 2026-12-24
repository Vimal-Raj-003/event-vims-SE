enum UserRole {
  attendee('attendee'),
  organiser('organiser'),
  superAdmin('super-admin');

  final String value;
  const UserRole(this.value);

  static UserRole fromString(String raw) {
    final normalized = raw.toLowerCase().replaceAll('_', '-');
    switch (normalized) {
      case 'organiser':
        return UserRole.organiser;
      case 'super-admin':
      case 'superadmin':
        return UserRole.superAdmin;
      default:
        return UserRole.attendee;
    }
  }
}

class AuthTokens {
  final String accessToken;
  final String refreshToken;

  const AuthTokens({
    required this.accessToken,
    required this.refreshToken,
  });

  factory AuthTokens.fromJson(Map<String, dynamic> json) {
    final source = json['data'] is Map<String, dynamic>
        ? json['data'] as Map<String, dynamic>
        : json;
    return AuthTokens(
      accessToken: (source['accessToken'] ?? '') as String,
      refreshToken: (source['refreshToken'] ?? '') as String,
    );
  }

  Map<String, dynamic> toJson() => {
        'accessToken': accessToken,
        'refreshToken': refreshToken,
      };
}

class AuthUser {
  final String id;
  final String email;
  final String name;
  final UserRole role;
  final String? organisation;
  final String? eventId;
  final String? avatarUrl;

  const AuthUser({
    required this.id,
    required this.email,
    required this.name,
    required this.role,
    this.organisation,
    this.eventId,
    this.avatarUrl,
  });

  String get initials {
    final parts = name.trim().split(RegExp(r'\s+'));
    if (parts.isEmpty || parts.first.isEmpty) {
      return email.isNotEmpty ? email[0].toUpperCase() : 'V';
    }
    if (parts.length == 1) {
      return parts.first.substring(0, parts.first.length >= 2 ? 2 : 1).toUpperCase();
    }
    return '${parts.first[0]}${parts[1][0]}'.toUpperCase();
  }

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    final email = (json['email'] ?? '') as String;
    final rawName = (json['name'] as String?)?.trim();
    return AuthUser(
      id: (json['id'] ?? '') as String,
      email: email,
      name: (rawName != null && rawName.isNotEmpty)
          ? rawName
          : email.split('@').first,
      role: UserRole.fromString((json['role'] ?? 'attendee') as String),
      organisation: json['organisation'] as String?,
      eventId: json['eventId'] as String?,
      avatarUrl: json['avatarUrl'] as String?,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'email': email,
        'name': name,
        'role': role.value,
        if (organisation != null) 'organisation': organisation,
        if (eventId != null) 'eventId': eventId,
        if (avatarUrl != null) 'avatarUrl': avatarUrl,
      };
}

class PublicOrganiserOption {
  final String id;
  final String name;
  final String organisation;
  final int eventCount;
  final int liveEventCount;
  final int upcomingEventCount;
  final int pastEventCount;

  const PublicOrganiserOption({
    required this.id,
    required this.name,
    required this.organisation,
    required this.eventCount,
    required this.liveEventCount,
    required this.upcomingEventCount,
    required this.pastEventCount,
  });

  String get bucket {
    if (liveEventCount > 0) return 'LIVE';
    if (upcomingEventCount > 0) return 'UPCOMING';
    return 'PAST';
  }

  String get badgeLabel {
    if (liveEventCount > 0 && upcomingEventCount > 0) {
      return '$liveEventCount live · $upcomingEventCount upcoming';
    }
    if (liveEventCount > 0) return '$liveEventCount live';
    if (upcomingEventCount > 0) return '$upcomingEventCount upcoming';
    return '$pastEventCount past';
  }

  factory PublicOrganiserOption.fromJson(Map<String, dynamic> json) {
    return PublicOrganiserOption(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      organisation: (json['organisation'] ?? '') as String,
      eventCount: (json['eventCount'] as num?)?.toInt() ?? 0,
      liveEventCount: (json['liveEventCount'] as num?)?.toInt() ?? 0,
      upcomingEventCount: (json['upcomingEventCount'] as num?)?.toInt() ?? 0,
      pastEventCount: (json['pastEventCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class PublicEventOption {
  final String id;
  final String name;
  final String startAt;
  final String endAt;
  final String venue;
  final String bucket;
  final String organiserName;
  final String organisation;

  const PublicEventOption({
    required this.id,
    required this.name,
    required this.startAt,
    required this.endAt,
    required this.venue,
    required this.bucket,
    this.organiserName = '',
    this.organisation = '',
  });

  factory PublicEventOption.fromJson(Map<String, dynamic> json) {
    return PublicEventOption(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      startAt: (json['startAt'] ?? '') as String,
      endAt: (json['endAt'] ?? '') as String,
      venue: (json['venue'] ?? '') as String,
      bucket: (json['bucket'] ?? 'UPCOMING') as String,
      organiserName: (json['organiserName'] ?? '') as String,
      organisation: (json['organisation'] ?? '') as String,
    );
  }
}
