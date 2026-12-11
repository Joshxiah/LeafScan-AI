/**
 * Full-screen "Saved on your phone" state: there was no internet and this build cannot
 * scan on the phone (Expo Go, web), so the photo was queued (src/services/pendingScans.ts)
 * and the server scans it by itself once the phone is back online. The result then
 * appears in History.
 *
 * The camera screen decides what the buttons do; this component only draws them.
 * The wording lives in `t.savedOffline` (src/i18n/translations.ts).
 */

import { View, Text, Image, ScrollView } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import ActionButton from './ActionButton';
import { useLanguage } from '../context/LanguageContext';

export default function SavedOffline({
  imageUri,
  onScanAnother,
  onBackToHome,
}: {
  /** The local photo that was saved. */
  imageUri: string;
  /** Back to the camera. */
  onScanAnother: () => void;
  /** Leave the scan flow. */
  onBackToHome: () => void;
}) {
  const { t } = useLanguage();

  return (
    <SafeAreaView className="flex-1 bg-gray-50" edges={['top', 'bottom']}>
      {/* Light page: dark status-bar icons (the app default is light, for the green headers). */}
      <StatusBar style="dark" />

      <ScrollView
        contentContainerClassName="px-6 pb-10 pt-8"
        showsVerticalScrollIndicator={false}
      >
        <Text className="text-2xl font-bold text-gray-900">{t.savedOffline.title}</Text>
        <Text className="mt-1 text-sm text-gray-500">{t.savedOffline.subtitle}</Text>

        <View className="mt-6 overflow-hidden rounded-2xl bg-white">
          <Image source={{ uri: imageUri }} className="aspect-square w-full" resizeMode="cover" />
        </View>

        <View className="mt-7">
          <ActionButton
            variant="primary"
            onPress={onScanAnother}
            label={t.savedOffline.scanAnother}
          />
          <ActionButton
            onPress={onBackToHome}
            label={t.savedOffline.backToHome}
            className="mt-3"
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
