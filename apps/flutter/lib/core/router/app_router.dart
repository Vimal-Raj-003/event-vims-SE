import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/auth/attendee_verify_screen.dart';
import '../../features/auth/common_login_screen.dart';
import '../../features/auth/create_account_screen.dart';
import '../../features/auth/forgot_password_screen.dart';
import '../../features/auth/landing_screen.dart';
import '../../features/auth/organiser_apply_screen.dart';
import '../../features/auth/verify_email_otp_screen.dart';
import '../../features/event/event_qr_landing_screen.dart';
import '../../features/event/event_quick_register_screen.dart';
import '../../features/home/role_home_screen.dart';

final appRouterProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) => const LandingScreen(),
      ),
      GoRoute(
        path: '/login',
        builder: (context, state) => CommonLoginScreen(
          redirectTo: state.uri.queryParameters['redirect'],
          intent: state.uri.queryParameters['intent'],
        ),
      ),
      GoRoute(
        path: '/register',
        builder: (context, state) => CreateAccountScreen(
          redirectTo: state.uri.queryParameters['redirect'],
          intent: state.uri.queryParameters['intent'],
        ),
      ),
      GoRoute(
        path: '/verify-email',
        builder: (context, state) => VerifyEmailOtpScreen(
          email: state.uri.queryParameters['email'] ?? '',
          devOtp: state.uri.queryParameters['devOtp'],
          redirectTo: state.uri.queryParameters['redirect'],
          intent: state.uri.queryParameters['intent'],
        ),
      ),
      GoRoute(
        path: '/forgot-password',
        builder: (context, state) => const ForgotPasswordScreen(),
      ),
      GoRoute(
        path: '/organiser/apply',
        builder: (context, state) => const OrganiserApplyScreen(),
      ),
      GoRoute(
        path: '/attendee/home',
        builder: (context, state) =>
            const RoleHomeScreen(portal: PortalView.attendee),
      ),
      GoRoute(
        path: '/organiser/dashboard',
        builder: (context, state) =>
            const RoleHomeScreen(portal: PortalView.organiser),
      ),
      GoRoute(
        path: '/admin/overview',
        builder: (context, state) =>
            const RoleHomeScreen(portal: PortalView.admin),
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
      // Legacy auth routes redirected cleanly to unified auth
      GoRoute(
        path: '/auth/attendee/login',
        redirect: (context, state) {
          final eventId = state.uri.queryParameters['eventId'];
          if (eventId != null && eventId.isNotEmpty) {
            return '/login?redirect=${Uri.encodeComponent('/e/$eventId')}';
          }
          return '/login';
        },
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
        redirect: (_, __) => '/login',
      ),
      GoRoute(
        path: '/auth/organiser/signup',
        redirect: (_, __) => '/organiser/apply',
      ),
      GoRoute(
        path: '/auth/super-admin/login',
        redirect: (_, __) => '/login',
      ),
    ],
  );
});
