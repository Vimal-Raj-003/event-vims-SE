import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/auth/attendee_login_screen.dart';
import '../../features/auth/attendee_verify_screen.dart';
import '../../features/auth/landing_screen.dart';
import '../../features/auth/organiser_login_screen.dart';
import '../../features/auth/organiser_signup_screen.dart';
import '../../features/auth/super_admin_login_screen.dart';
import '../../features/event/event_qr_landing_screen.dart';
import '../../features/event/event_quick_register_screen.dart';

final appRouterProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) => const LandingScreen(),
      ),
      GoRoute(
        path: '/e/:eventSlug',
        builder: (context, state) => EventQrLandingScreen(
          eventSlug: state.pathParameters['eventSlug'] ?? '',
        ),
      ),
      GoRoute(
        path: '/event/register',
        builder: (context, state) => EventQuickRegisterScreen(
          eventId: state.uri.queryParameters['eventId'] ?? '',
          eventName: state.uri.queryParameters['eventName'] ?? 'VIMS Event',
        ),
      ),
      GoRoute(
        path: '/auth/attendee/login',
        builder: (context, state) => AttendeeLoginScreen(
          initialEventId: state.uri.queryParameters['eventId'],
        ),
      ),
      GoRoute(
        path: '/auth/attendee/verify',
        builder: (context, state) => AttendeeVerifyScreen(
          eventId: state.uri.queryParameters['eventId'] ?? '',
          email: state.uri.queryParameters['email'] ?? '',
          eventName: state.uri.queryParameters['eventName'] ?? 'your event',
        ),
      ),
      GoRoute(
        path: '/auth/organiser/login',
        builder: (context, state) => const OrganiserLoginScreen(),
      ),
      GoRoute(
        path: '/auth/organiser/signup',
        builder: (context, state) => const OrganiserSignupScreen(),
      ),
      GoRoute(
        path: '/auth/super-admin/login',
        builder: (context, state) => const SuperAdminLoginScreen(),
      ),
    ],
  );
});
