import 'dart:convert';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/network/api_client.dart';
import '../core/network/api_endpoints.dart';
import '../models/auth_models.dart';
import 'config_provider.dart';

const _kAuthUserKey = 'vims:auth_user';
const _kAuthTokensKey = 'vims:auth_tokens';
const _kActiveEventKey = 'vims:active_event_id';
const _kProfileCompletedKey = 'vims:profile_completed';

class AuthState {
  final AuthUser? user;
  final AuthTokens? tokens;
  final String? activeEventId;
  final bool profileCompleted;

  const AuthState({
    this.user,
    this.tokens,
    this.activeEventId,
    this.profileCompleted = false,
  });

  bool get isAuthenticated =>
      user != null && tokens != null && tokens!.accessToken.isNotEmpty;

  String get defaultHomeRoute {
    if (!isAuthenticated) return '/';
    final u = user!;
    if (u.capabilities.admin || u.role == UserRole.superAdmin) {
      return '/admin/overview';
    }
    if (u.capabilities.organiser || u.role == UserRole.organiser) {
      return '/organiser/dashboard';
    }
    return '/attendee/home';
  }

  AuthState copyWith({
    AuthUser? user,
    AuthTokens? tokens,
    String? activeEventId,
    bool? profileCompleted,
    bool clearAll = false,
  }) {
    if (clearAll) return const AuthState();
    return AuthState(
      user: user ?? this.user,
      tokens: tokens ?? this.tokens,
      activeEventId: activeEventId ?? this.activeEventId,
      profileCompleted: profileCompleted ?? this.profileCompleted,
    );
  }
}

class AuthNotifier extends StateNotifier<AuthState> {
  final SharedPreferences _prefs;
  final ApiClient _apiClient;

  AuthNotifier(this._prefs, this._apiClient) : super(_restore(_prefs)) {
    _apiClient.updateAuthHooks(
      readTokens: () => state.tokens,
      saveTokens: updateTokens,
      onAuthExpired: clearSession,
    );
  }

  static AuthState _restore(SharedPreferences prefs) {
    try {
      final userRaw = prefs.getString(_kAuthUserKey);
      final tokensRaw = prefs.getString(_kAuthTokensKey);
      if (userRaw == null || tokensRaw == null) return const AuthState();

      final user = AuthUser.fromJson(
        jsonDecode(userRaw) as Map<String, dynamic>,
      );
      final tokens = AuthTokens.fromJson(
        jsonDecode(tokensRaw) as Map<String, dynamic>,
      );
      final activeEventId =
          prefs.getString(_kActiveEventKey) ?? user.eventId;
      final profileCompleted =
          prefs.getBool(_kProfileCompletedKey) ?? false;

      return AuthState(
        user: user,
        tokens: tokens,
        activeEventId: activeEventId,
        profileCompleted: profileCompleted,
      );
    } catch (_) {
      return const AuthState();
    }
  }

  Future<void> setSession({
    required AuthUser user,
    required AuthTokens tokens,
    String? activeEventId,
    bool profileCompleted = false,
  }) async {
    final resolvedEventId = activeEventId ?? user.eventId;
    await _prefs.setString(_kAuthUserKey, jsonEncode(user.toJson()));
    await _prefs.setString(_kAuthTokensKey, jsonEncode(tokens.toJson()));
    if (resolvedEventId != null && resolvedEventId.isNotEmpty) {
      await _prefs.setString(_kActiveEventKey, resolvedEventId);
    }
    await _prefs.setBool(_kProfileCompletedKey, profileCompleted);

    state = AuthState(
      user: user,
      tokens: tokens,
      activeEventId: resolvedEventId,
      profileCompleted: profileCompleted,
    );
  }

  Future<void> updateTokens(AuthTokens tokens) async {
    await _prefs.setString(_kAuthTokensKey, jsonEncode(tokens.toJson()));
    state = state.copyWith(tokens: tokens);
  }

  Future<void> setProfileCompleted(bool completed) async {
    await _prefs.setBool(_kProfileCompletedKey, completed);
    state = state.copyWith(profileCompleted: completed);
  }

  Future<void> updateUserName(String name) async {
    final current = state.user;
    if (current == null) return;
    final updated = AuthUser(
      id: current.id,
      userId: current.userId,
      email: current.email,
      mobile: current.mobile,
      adminLoginId: current.adminLoginId,
      name: name,
      role: current.role,
      capabilities: current.capabilities,
      status: current.status,
      defaultPortal: current.defaultPortal,
      organisation: current.organisation,
      organiserId: current.organiserId,
      attendeeId: current.attendeeId,
      eventId: current.eventId,
      avatarUrl: current.avatarUrl,
      organiserApplication: current.organiserApplication,
    );
    await _prefs.setString(_kAuthUserKey, jsonEncode(updated.toJson()));
    state = state.copyWith(user: updated);
  }

  /// Fetches live account status and capabilities from GET /auth/me.
  /// Clears session automatically if account was blocked or revoked.
  Future<AuthUser?> refreshSessionFromServer() async {
    if (!state.isAuthenticated) return null;
    try {
      final res = await _apiClient.dio.get<Map<String, dynamic>>(
        ApiEndpoints.authMe,
      );
      final data = res.data ?? const {};
      final userMap = (data['user'] as Map<String, dynamic>?) ?? data;
      final freshUser = AuthUser.fromJson(userMap);
      if (freshUser.status == 'BLOCKED' || freshUser.status == 'SUSPENDED') {
        await clearSession();
        return null;
      }
      await _prefs.setString(_kAuthUserKey, jsonEncode(freshUser.toJson()));
      state = state.copyWith(
        user: freshUser,
        activeEventId: freshUser.eventId ?? state.activeEventId,
      );
      return freshUser;
    } catch (_) {
      return state.user;
    }
  }

  Future<void> clearSession() async {
    await _prefs.remove(_kAuthUserKey);
    await _prefs.remove(_kAuthTokensKey);
    await _prefs.remove(_kActiveEventKey);
    await _prefs.remove(_kProfileCompletedKey);
    state = const AuthState();
  }

  Future<void> logout() async {
    try {
      await _apiClient.dio.post<dynamic>(ApiEndpoints.logout);
    } catch (_) {
      // Proceed with local sign-out even if server call fails
    }
    await clearSession();
  }
}

final authProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  final prefs = ref.watch(sharedPreferencesProvider);
  final client = ref.watch(apiClientProvider);
  return AuthNotifier(prefs, client);
});
