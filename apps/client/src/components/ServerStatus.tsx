import type { HealthResponse } from '@saanmi/shared-types';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { fetchHealth } from '@/lib/api';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; data: HealthResponse }
  | { kind: 'error'; message: string };

/** Zeigt ehrlich an, ob das Backend erreichbar ist – ohne Annahmen oder Platzhalterwerte. */
export function ServerStatus() {
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = () => {
    setState({ kind: 'loading' });
    fetchHealth()
      .then((data) => setState({ kind: 'ok', data }))
      .catch((e: Error) => setState({ kind: 'error', message: e.message }));
  };

  useEffect(load, []);

  return (
    <View className="rounded-lg border border-light-border bg-light-surface p-4 dark:border-dark-border dark:bg-dark-surface">
      <Text className="mb-2 text-base font-semibold text-light-text dark:text-dark-text">
        Serverstatus
      </Text>
      {state.kind === 'loading' && (
        <View className="flex-row items-center gap-2">
          <ActivityIndicator />
          <Text className="text-light-textMuted dark:text-dark-textMuted">Verbinde …</Text>
        </View>
      )}
      {state.kind === 'ok' && (
        <Text testID="server-ok" className="text-light-success dark:text-dark-success">
          Verbunden · Version {state.data.version}
        </Text>
      )}
      {state.kind === 'error' && (
        <View>
          <Text testID="server-error" className="text-light-danger dark:text-dark-danger">
            {state.message}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={load}
            className="mt-3 self-start rounded-md bg-light-primary px-4 py-2 dark:bg-dark-primary"
          >
            <Text className="font-medium text-light-primaryText dark:text-dark-primaryText">
              Erneut versuchen
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
