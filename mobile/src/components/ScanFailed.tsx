/**
 * Full-screen state for a photo that could not be scanned - the server or the
 * on-device model failed (or the connection did), as opposed to <InvalidImageError>,
 * where the scan worked and the photo was simply not a corn leaf.
 *
 * Same layout as <InvalidImageError>: app bar, red banner (with the reason), the
 * photo that was being scanned, and two buttons pinned to the bottom:
 *
 *   [Try again]            scans the SAME photo again
 *   [Take another photo]   back to the camera
 *
 * The camera screen decides what the buttons do; this component only draws them.
 * The wording lives in `t.scanError` (src/i18n/translations.ts).
 */

import { View, Text, Image, Pressable, ScrollView, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import ActionButton from './ActionButton';
import AlertBadge from './AlertBadge';
import { useLanguage } from '../context/LanguageContext';
import { brand } from '../constants/theme';

/** Same cap as <InvalidImageError>: keeps the banner and buttons in view on a small phone. */
const MAX_PHOTO_HEIGHT_FRACTION = 0.35;

export default function ScanFailed({
  imageUri,
  message,
  onBack,
  onTryAgain,
  onTakeAnother,
}: {
  /** The local file that was being scanned. */
  imageUri: string;
  /** Why it failed, already in the farmer's language. */
  message: string;
  /** The app bar's back arrow. */
  onBack: () => void;
  /** Scan the same photo again. */
  onTryAgain: () => void;
  /** Go back to the camera. */
  onTakeAnother: () => void;
}) {
  const { t } = useLanguage();
  const { height: windowHeight } = useWindowDimensions();

  return (
    <SafeAreaView className="flex-1 bg-[#F5FAF6]" edges={['top', 'bottom']}>
      {/* Light page: dark status-bar icons (the app default is light, for the green headers). */}
      <StatusBar style="dark" />

      {/* ---------- App bar ---------- */}
      <View className="h-14 flex-row items-center px-2">
        <Pressable
          onPress={onBack}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t.common.back}
          className="h-12 w-12 items-center justify-center rounded-full active:bg-black/5"
        >
          <Ionicons name="arrow-back" size={24} color={brand.ink} />
        </Pressable>
        <Text accessibilityRole="header" className="ml-1 text-[18px] font-bold text-[#16241B]">
          {t.scan.title}
        </Text>
      </View>

      <ScrollView
        contentContainerClassName="px-6 pb-6 pt-2"
        showsVerticalScrollIndicator={false}
      >
        <View
          accessibilityRole="alert"
          className="flex-row items-start rounded-xl border border-red-200 bg-red-50 px-4 py-3"
        >
          <AlertBadge />
          <View className="ml-3 flex-1">
            <Text className="text-lg font-bold text-red-800">{t.scanError.title}</Text>
            <Text className="mt-1 text-sm text-red-700">{message}</Text>
          </View>
        </View>

        <View className="mt-4 overflow-hidden rounded-2xl bg-white">
          <Image
            source={{ uri: imageUri }}
            className="aspect-square w-full"
            style={{ maxHeight: windowHeight * MAX_PHOTO_HEIGHT_FRACTION }}
            resizeMode="cover"
          />
        </View>
      </ScrollView>

      {/* ---------- Pinned actions ---------- */}
      <View className="border-t border-[#EEF5EF] bg-[#F5FAF6] px-6 pb-4 pt-3">
        <ActionButton variant="primary" onPress={onTryAgain} label={t.scanError.tryAgain} />
        <ActionButton
          onPress={onTakeAnother}
          label={t.invalidImage.takeAnother}
          className="mt-3"
        />
      </View>
    </SafeAreaView>
  );
}
