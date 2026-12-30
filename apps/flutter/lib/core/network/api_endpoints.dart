class ApiEndpoints {
  // Public
  static const String health = '/health';
  static const String publicStats = '/public/stats';
  static const String publicOrganisers = '/public/organisers';
  static String publicOrganiserEvents(String organiserId) =>
      '/public/organisers/$organiserId/events';
  static const String publicActiveEvents = '/public/events/active';
  static String qrResolve(String shortHash) => '/qr/$shortHash';
  static String qrImage(String shortHash) => '/qr/$shortHash/image';
  static String qrDownload(String shortHash) => '/qr/$shortHash/download';

  // Unified Auth
  static const String login = '/auth/login';
  static const String register = '/auth/register';
  static const String verifyEmail = '/auth/verify-email';
  static const String resendOtp = '/auth/resend-otp';
  static const String forgotPassword = '/auth/forgot-password';
  static const String resetPassword = '/auth/reset-password';
  static const String authMe = '/auth/me';
  static const String organiserApplication = '/auth/organiser-application';
  static const String organiserApplicationMe = '/auth/organiser-application/me';
  static String joinEvent(String eventId) => '/auth/events/$eventId/join';

  // Legacy Auth (kept for backward compatibility)
  static const String attendeeRequestOtp = '/auth/attendee/request-otp';
  static const String attendeeVerifyOtp = '/auth/attendee/verify-otp';
  static const String attendeeQuickOnboard = '/auth/attendee/quick-onboard';
  static const String ocrScanCard = '/ocr/scan-card';
  static const String organiserSignup = '/auth/organiser/signup';
  static const String organiserVerify = '/auth/organiser/verify';
  static const String organiserResendVerification =
      '/auth/organiser/resend-verification';
  static const String organiserLogin = '/auth/organiser/login';
  static const String superAdminLogin = '/auth/super-admin/login';
  static const String refresh = '/auth/refresh';
  static const String logout = '/auth/logout';

  // Attendee
  static const String attendeeMe = '/attendees/me';
  static const String attendeeProfileStatus = '/attendees/me/profile-status';
  static const String attendeeWizardStep = '/attendees/me/wizard-step';
  static const String attendeeBusinessCard = '/attendees/me/card';
  static const String attendeeCardShared = '/attendees/me/card/shared';
  static const String attendeeAnalytics = '/attendees/me/analytics';
  static const String attendeeAnalyticsTrends = '/attendees/me/analytics/trends';
  static const String attendeeDataExport = '/attendees/me/data-export';
  static const String attendeeRequestDeletion = '/attendees/me/request-deletion';
  static String attendeePublicProfile(String attendeeId) =>
      '/attendees/$attendeeId/profile';
  static String attendeeTrackView(String attendeeId) =>
      '/attendees/$attendeeId/view';
  static String attendeeVcard(String attendeeId) =>
      '/attendees/$attendeeId/vcard';

  static String eventDirectory(String eventId) => '/events/$eventId/directory';
  static String eventConnections(String eventId) =>
      '/events/$eventId/connections';
  static String eventConnectionRequests(String eventId) =>
      '/events/$eventId/connections/requests';
  static String acceptConnection(String eventId, String connectionId) =>
      '/events/$eventId/connections/$connectionId/accept';
  static String declineConnection(String eventId, String connectionId) =>
      '/events/$eventId/connections/$connectionId/decline';
  static String withdrawConnection(String eventId, String connectionId) =>
      '/events/$eventId/connections/$connectionId/withdraw';
  static String eventSuggestions(String eventId) =>
      '/events/$eventId/suggestions';
  static String refreshEventSuggestions(String eventId) =>
      '/events/$eventId/suggestions/refresh';
  static String eventActivities(String eventId) =>
      '/events/$eventId/activities';

  static const String notifications = '/notifications';
  static String markNotificationRead(String id) => '/notifications/$id/read';
  static const String markAllNotificationsRead = '/notifications/read-all';

  // Organiser
  static const String events = '/events';
  static String eventDetail(String eventId) => '/events/$eventId';
  static String publishEvent(String eventId) => '/events/$eventId/publish';
  static String eventStats(String eventId) => '/events/$eventId/stats';
  static String eventAttendees(String eventId) => '/events/$eventId/attendees';
  static String inviteAttendee(String eventId) =>
      '/events/$eventId/invite-attendee';
  static String eventAnnouncements(String eventId) =>
      '/events/$eventId/announcements';
  static String eventExport(String eventId) => '/events/$eventId/export';
  static String organiserEventActivity(String eventId) =>
      '/organiser/events/$eventId/activity';
  static const String organiserProfile = '/organiser/profile';
  static const String organiserPassword = '/organiser/password';
  static const String organiserSettings = '/organiser/settings';
  static const String supportTickets = '/support-tickets';

  // Storage
  static const String storageUpload = '/storage/upload';

  // Super Admin
  static const String adminAnalytics = '/admin/analytics';
  static const String adminUsers = '/admin/users';
  static String adminBlockUser(String id) => '/admin/users/$id/block';
  static String adminUnblockUser(String id) => '/admin/users/$id/unblock';
  static const String adminOrganiserApplications =
      '/admin/organiser-applications';
  static String adminApproveOrganiserApp(String id) =>
      '/admin/organiser-applications/$id/approve';
  static String adminRejectOrganiserApp(String id) =>
      '/admin/organiser-applications/$id/reject';
  static const String adminAdmins = '/admin/admins';
  static const String adminOrganisers = '/admin/organisers';
  static String adminSuspendOrganiser(String id) =>
      '/admin/organisers/$id/suspend';
  static String adminReactivateOrganiser(String id) =>
      '/admin/organisers/$id/reactivate';
  static const String adminEvents = '/admin/events';
  static String adminEventDetail(String id) => '/admin/events/$id';
  static const String adminDeletionRequests = '/admin/deletion-requests';
  static String adminApproveDeletion(String id) =>
      '/admin/deletion-requests/$id/approve';
  static String adminRejectDeletion(String id) =>
      '/admin/deletion-requests/$id/reject';
  static const String adminSupportTickets = '/admin/support-tickets';
  static String adminSupportTicketDetail(String id) =>
      '/admin/support-tickets/$id';
  static const String adminAuditLog = '/admin/audit-log';
  static const String adminExportOrganisers = '/admin/export/organisers';
  static const String adminExportEvents = '/admin/export/events';
  static const String adminExportAttendees = '/admin/export/attendees';
}
