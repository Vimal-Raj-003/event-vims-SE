import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config/app_config.dart';
import '../../models/auth_models.dart';
import 'api_endpoints.dart';

class ApiException implements Exception {
  final String message;
  final int? statusCode;

  const ApiException(this.message, {this.statusCode});

  @override
  String toString() => message;
}

class ApiClient {
  late final Dio dio;
  String _baseUrl;
  AuthTokens? Function() _readTokens;
  Future<void> Function(AuthTokens tokens) _saveTokens;
  Future<void> Function() _onAuthExpired;

  Completer<AuthTokens>? _refreshCompleter;

  ApiClient({
    required String baseUrl,
    required AuthTokens? Function() readTokens,
    required Future<void> Function(AuthTokens tokens) saveTokens,
    required Future<void> Function() onAuthExpired,
  })  : _baseUrl = baseUrl,
        _readTokens = readTokens,
        _saveTokens = saveTokens,
        _onAuthExpired = onAuthExpired {
    dio = Dio(
      BaseOptions(
        baseUrl: _baseUrl,
        connectTimeout: AppConfig.connectTimeout,
        receiveTimeout: AppConfig.receiveTimeout,
        headers: const {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
      ),
    );

    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          options.baseUrl = _baseUrl;
          final tokens = _readTokens();
          if (tokens != null && tokens.accessToken.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer ${tokens.accessToken}';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          final status = err.response?.statusCode;
          final alreadyRetried = err.requestOptions.extra['_retry'] == true;
          final isRefreshCall =
              err.requestOptions.path.contains(ApiEndpoints.refresh);

          if (status == 401 && !alreadyRetried && !isRefreshCall) {
            final tokens = _readTokens();
            if (tokens == null || tokens.refreshToken.isEmpty) {
              await _onAuthExpired();
              return handler.next(err);
            }

            try {
              final fresh = await _refreshTokensSingleFlight(
                tokens.refreshToken,
              );
              final req = err.requestOptions;
              req.extra['_retry'] = true;
              req.headers['Authorization'] = 'Bearer ${fresh.accessToken}';
              final retryRes = await dio.fetch<dynamic>(req);
              return handler.resolve(retryRes);
            } catch (_) {
              await _onAuthExpired();
              return handler.next(err);
            }
          }

          handler.next(err);
        },
      ),
    );
  }

  String get baseUrl => _baseUrl;

  void updateBaseUrl(String newBaseUrl) {
    _baseUrl = newBaseUrl.endsWith('/')
        ? newBaseUrl.substring(0, newBaseUrl.length - 1)
        : newBaseUrl;
    dio.options.baseUrl = _baseUrl;
  }

  void updateAuthHooks({
    required AuthTokens? Function() readTokens,
    required Future<void> Function(AuthTokens tokens) saveTokens,
    required Future<void> Function() onAuthExpired,
  }) {
    _readTokens = readTokens;
    _saveTokens = saveTokens;
    _onAuthExpired = onAuthExpired;
  }

  Future<AuthTokens> _refreshTokensSingleFlight(String refreshToken) async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }
    final completer = Completer<AuthTokens>();
    _refreshCompleter = completer;

    try {
      final rawDio = Dio(
        BaseOptions(
          baseUrl: _baseUrl,
          connectTimeout: AppConfig.connectTimeout,
          receiveTimeout: AppConfig.receiveTimeout,
        ),
      );
      final res = await rawDio.post<Map<String, dynamic>>(
        ApiEndpoints.refresh,
        data: {'refreshToken': refreshToken},
      );
      final tokens = AuthTokens.fromJson(res.data ?? const {});
      if (tokens.accessToken.isEmpty) {
        throw const ApiException('Failed to refresh session');
      }
      await _saveTokens(tokens);
      completer.complete(tokens);
      return tokens;
    } catch (e) {
      completer.completeError(e);
      rethrow;
    } finally {
      _refreshCompleter = null;
    }
  }

  static String extractErrorMessage(Object error) {
    if (error is ApiException) return error.message;
    if (error is DioException) {
      if (error.type == DioExceptionType.connectionTimeout ||
          error.type == DioExceptionType.receiveTimeout ||
          error.type == DioExceptionType.connectionError) {
        return 'Cannot reach the VIMS API server. Check your network or API URL.';
      }
      final data = error.response?.data;
      if (data is Map<String, dynamic>) {
        final msg = data['message'];
        if (msg is List && msg.isNotEmpty) {
          return msg.map((e) => e.toString()).join(', ');
        }
        if (msg is String && msg.isNotEmpty) {
          return msg;
        }
      }
      return error.message ?? 'Request failed (${error.response?.statusCode ?? 'network'})';
    }
    return error.toString();
  }
}

final apiClientProvider = Provider<ApiClient>((ref) {
  throw UnimplementedError('apiClientProvider must be overridden in ProviderScope');
});
