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
      case 'admin':
        return UserRole.superAdmin;
      default:
        return UserRole.attendee;
    }
  }
}

class UserCapabilities {
  final bool attendee;
  final bool organiser;
  final bool admin;

  const UserCapabilities({
    this.attendee = true,
    this.organiser = false,
    this.admin = false,
  });

  factory UserCapabilities.fromJson(Map<String, dynamic>? json, UserRole role) {
    if (json == null) {
      return UserCapabilities(
        attendee: true,
        organiser: role == UserRole.organiser || role == UserRole.superAdmin,
        admin: role == UserRole.superAdmin,
      );
    }
    return UserCapabilities(
      attendee: (json['attendee'] as bool?) ?? true,
      organiser: (json['organiser'] as bool?) ?? (role == UserRole.organiser),
      admin: (json['admin'] as bool?) ?? (role == UserRole.superAdmin),
    );
  }

  Map<String, dynamic> toJson() => {
        'attendee': attendee,
        'organiser': organiser,
        'admin': admin,
      };
}

class OrganiserApplicationInfo {
  final String id;
  final String organisationName;
  final String status; // PENDING | APPROVED | REJECTED
  final String? rejectionReason;
  final String? createdAt;

  const OrganiserApplicationInfo({
    required this.id,
    required this.organisationName,
    required this.status,
    this.rejectionReason,
    this.createdAt,
  });

  factory OrganiserApplicationInfo.fromJson(Map<String, dynamic> json) {
    return OrganiserApplicationInfo(
      id: (json['id'] ?? '') as String,
      organisationName: (json['organisationName'] ?? '') as String,
      status: (json['status'] ?? 'PENDING') as String,
      rejectionReason: json['rejectionReason'] as String?,
      createdAt: json['createdAt'] as String?,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'organisationName': organisationName,
        'status': status,
        if (rejectionReason != null) 'rejectionReason': rejectionReason,
        if (createdAt != null) 'createdAt': createdAt,
      };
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
  final String? userId;
  final String email;
  final String? mobile;
  final String? adminLoginId;
  final String name;
  final UserRole role;
  final UserCapabilities capabilities;
  final String status;
  final String? defaultPortal;
  final String? organisation;
  final String? organiserId;
  final String? attendeeId;
  final String? eventId;
  final String? avatarUrl;
  final OrganiserApplicationInfo? organiserApplication;

  const AuthUser({
    required this.id,
    this.userId,
    required this.email,
    this.mobile,
    this.adminLoginId,
    required this.name,
    required this.role,
    this.capabilities = const UserCapabilities(),
    this.status = 'ACTIVE',
    this.defaultPortal,
    this.organisation,
    this.organiserId,
    this.attendeeId,
    this.eventId,
    this.avatarUrl,
    this.organiserApplication,
  });

  String get initials {
    final parts = name.trim().split(RegExp(r'\s+'));
    if (parts.isEmpty || parts.first.isEmpty) {
      return email.isNotEmpty ? email[0].toUpperCase() : 'V';
    }
    if (parts.length == 1) {
      return parts.first
          .substring(0, parts.first.length >= 2 ? 2 : 1)
          .toUpperCase();
    }
    return '${parts.first[0]}${parts[1][0]}'.toUpperCase();
  }

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    final email = (json['email'] ?? '') as String;
    final rawName =
        ((json['fullName'] ?? json['name']) as String?)?.trim();
    final capMap = json['capabilities'] is Map<String, dynamic>
        ? json['capabilities'] as Map<String, dynamic>
        : null;
    final defaultPortal = json['defaultPortal'] as String?;
    final rawRole = (json['role'] as String?) ??
        (capMap?['admin'] == true || defaultPortal == 'ADMIN'
            ? 'super-admin'
            : capMap?['organiser'] == true || defaultPortal == 'ORGANISER'
                ? 'organiser'
                : 'attendee');
    final role = UserRole.fromString(rawRole);
    final appMap = json['organiserApplication'] is Map<String, dynamic>
        ? json['organiserApplication'] as Map<String, dynamic>
        : null;

    return AuthUser(
      id: (json['id'] ?? json['userId'] ?? '') as String,
      userId: (json['userId'] ?? json['id']) as String?,
      email: email,
      mobile: json['mobile'] as String?,
      adminLoginId: json['adminLoginId'] as String?,
      name: (rawName != null && rawName.isNotEmpty)
          ? rawName
          : email.split('@').first,
      role: role,
      capabilities: UserCapabilities.fromJson(capMap, role),
      status: (json['status'] as String?) ?? 'ACTIVE',
      defaultPortal: defaultPortal,
      organisation: json['organisation'] as String?,
      organiserId: json['organiserId'] as String?,
      attendeeId: json['attendeeId'] as String?,
      eventId: (json['eventId'] ?? json['activeEventId']) as String?,
      avatarUrl: json['avatarUrl'] as String?,
      organiserApplication:
          appMap != null ? OrganiserApplicationInfo.fromJson(appMap) : null,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        if (userId != null) 'userId': userId,
        'email': email,
        if (mobile != null) 'mobile': mobile,
        if (adminLoginId != null) 'adminLoginId': adminLoginId,
        'name': name,
        'fullName': name,
        'role': role.value,
        'capabilities': capabilities.toJson(),
        'status': status,
        if (defaultPortal != null) 'defaultPortal': defaultPortal,
        if (organisation != null) 'organisation': organisation,
        if (organiserId != null) 'organiserId': organiserId,
        if (attendeeId != null) 'attendeeId': attendeeId,
        if (eventId != null) 'eventId': eventId,
        if (avatarUrl != null) 'avatarUrl': avatarUrl,
        if (organiserApplication != null)
          'organiserApplication': organiserApplication!.toJson(),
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
