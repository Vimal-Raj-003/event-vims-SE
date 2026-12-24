import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config/app_config.dart';
import '../../providers/config_provider.dart';
import 'common_states.dart';

Future<void> showApiSettingsSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (_) => const _ApiSettingsSheet(),
  );
}

class _ApiSettingsSheet extends ConsumerStatefulWidget {
  const _ApiSettingsSheet();

  @override
  ConsumerState<_ApiSettingsSheet> createState() => _ApiSettingsSheetState();
}

class _ApiSettingsSheetState extends ConsumerState<_ApiSettingsSheet> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: ref.read(apiBaseUrlProvider));
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final currentUrl = ref.watch(apiBaseUrlProvider);

    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 16,
        bottom: MediaQuery.of(context).viewInsets.bottom + 24,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Center(
            child: Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: Colors.grey.shade400,
                borderRadius: BorderRadius.circular(99),
              ),
            ),
          ),
          const SizedBox(height: 16),
          Text(
            'API Server Environment',
            style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w800,
                ),
          ),
          const SizedBox(height: 4),
          Text(
            'Point the app to Production or your local NestJS backend.',
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
          ),
          const SizedBox(height: 14),
          ...AppConfig.environmentPresets.entries.map((entry) {
            final selected = currentUrl == entry.value;
            return ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(
                selected
                    ? Icons.radio_button_checked_rounded
                    : Icons.radio_button_off_rounded,
                color: selected ? Theme.of(context).colorScheme.primary : null,
              ),
              title: Text(
                entry.key,
                style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
              ),
              subtitle: Text(entry.value, style: const TextStyle(fontSize: 12)),
              onTap: () {
                _controller.text = entry.value;
                ref.read(apiBaseUrlProvider.notifier).setBaseUrl(entry.value);
                Navigator.of(context).pop();
                showAppSnackBar(context, 'API URL set to ${entry.key}');
              },
            );
          }),
          const SizedBox(height: 12),
          TextField(
            controller: _controller,
            decoration: const InputDecoration(
              labelText: 'Custom API Base URL',
              hintText: 'https://se.vimsenterprise.com/api/v1',
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: () async {
                    await ref.read(apiBaseUrlProvider.notifier).reset();
                    if (context.mounted) {
                      Navigator.of(context).pop();
                      showAppSnackBar(context, 'Reset to default API URL');
                    }
                  },
                  child: const Text('Reset Default'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: FilledButton(
                  onPressed: () async {
                    await ref
                        .read(apiBaseUrlProvider.notifier)
                        .setBaseUrl(_controller.text);
                    if (context.mounted) {
                      Navigator.of(context).pop();
                      showAppSnackBar(context, 'Saved API URL');
                    }
                  },
                  child: const Text('Save URL'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
