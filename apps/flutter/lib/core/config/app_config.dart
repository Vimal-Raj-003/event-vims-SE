class AppConfig {
  static const String defaultApiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://se.vimsenterprise.com/api/v1',
  );

  static const String defaultWebAppUrl = String.fromEnvironment(
    'WEB_APP_URL',
    defaultValue: 'https://se.vimsenterprise.com',
  );

  static const Map<String, String> environmentPresets = {
    'Production (VIMS Cloud)': 'https://se.vimsenterprise.com/api/v1',
    'Local Dev (Web / iOS Sim)': 'http://localhost:4000/api/v1',
    'Local Dev (Android Emulator)': 'http://10.0.2.2:4000/api/v1',
  };

  static const Duration connectTimeout = Duration(seconds: 15);
  static const Duration receiveTimeout = Duration(seconds: 20);
}
