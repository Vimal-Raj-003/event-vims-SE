import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/config/app_config.dart';
import '../core/network/api_client.dart';

const _kApiBaseUrlKey = 'vims:api_base_url';

class ApiBaseUrlNotifier extends StateNotifier<String> {
  final SharedPreferences _prefs;
  final ApiClient _apiClient;

  ApiBaseUrlNotifier(this._prefs, this._apiClient)
      : super(_prefs.getString(_kApiBaseUrlKey) ?? AppConfig.defaultApiBaseUrl) {
    _apiClient.updateBaseUrl(state);
  }

  Future<void> setBaseUrl(String url) async {
    final cleaned = url.trim().replaceAll(RegExp(r'/+$'), '');
    if (cleaned.isEmpty) return;
    await _prefs.setString(_kApiBaseUrlKey, cleaned);
    _apiClient.updateBaseUrl(cleaned);
    state = cleaned;
  }

  Future<void> reset() async {
    await _prefs.remove(_kApiBaseUrlKey);
    _apiClient.updateBaseUrl(AppConfig.defaultApiBaseUrl);
    state = AppConfig.defaultApiBaseUrl;
  }
}

final sharedPreferencesProvider = Provider<SharedPreferences>((ref) {
  throw UnimplementedError('sharedPreferencesProvider must be overridden');
});

final apiBaseUrlProvider =
    StateNotifierProvider<ApiBaseUrlNotifier, String>((ref) {
  final prefs = ref.watch(sharedPreferencesProvider);
  final client = ref.watch(apiClientProvider);
  return ApiBaseUrlNotifier(prefs, client);
});
