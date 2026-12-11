/**
 * Camera Screen - live camera preview and capture. This is the Scan screen:
 * the raised Scan button in the tab bar opens it directly.
 *
 * Route: /camera
 *
 * There is no review step: the shutter and the gallery pick both go straight to
 * scanning (src/services/scanPhoto.ts), with an "Analyzing your photo..." overlay on
 * this screen while it runs. The gallery button sits next to the shutter, and on the
 * permission screen too, so a farmer who has not allowed the camera can still pick a
 * photo. What happens when the scan ends:
 *
 *   corn leaf ............. router.replace('/diagnosis'), so Back from Diagnosis goes to
 *                           the tabs and never to a loading screen
 *   not a corn leaf ....... <InvalidImageError> (nothing is saved)
 *   scan failed ........... <ScanFailed>: Try again (same photo) / Take another photo
 *   saved for later ....... <SavedOffline> (no internet, no on-device model in this build)
 *
 * Uses expo-camera's CameraView. Permission is requested here
 * rather than at app startup, so the farmer is asked at the
 * moment the reason is obvious.
 */

import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ActivityIndicator,
  BackHandler,
  Linking,
  StyleSheet,
} from 'react-native';
import { CameraView, CameraType, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import ActionButton from '../../src/components/ActionButton';
import InvalidImageError, { isInvalidImageError } from '../../src/components/InvalidImageError';
import SavedOffline from '../../src/components/SavedOffline';
import ScanFailed from '../../src/components/ScanFailed';
import { useAuth } from '../../src/context/AuthContext';
import { useLanguage } from '../../src/context/LanguageContext';
import { goToDiagnosis } from '../../src/navigation/diagnosis';
import { getErrorMessage } from '../../src/services/api';
import { warmUpOnDeviceModel } from '../../src/services/onDeviceScan';
import { scanPhoto, ScanPhotoAttempt } from '../../src/services/scanPhoto';
import { pickFromGallery } from '../../src/utils/pickFromGallery';
import { colors } from '../../src/constants/theme';

/** Where a photo came from: decides which button comes first on the "not a corn leaf" screen. */
type PhotoSource = 'camera' | 'gallery';

/** What this screen is showing. Everything but 'camera' / 'scanning' replaces the camera view. */
type ScreenState =
  | { name: 'camera' }
  | { name: 'scanning' }
  | { name: 'invalid'; uri: string; source: PhotoSource }
  | { name: 'failed'; uri: string; message: string }
  | { name: 'savedOffline'; uri: string };

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * The three tips shown over the camera, each with an icon that says what the tip is about
 * (they are guidance, not a checklist). The text is `t.scan[key]`, so it follows the language.
 */
const PHOTO_TIPS: { key: 'tip1' | 'tip2' | 'tip3'; icon: IoniconName }[] = [
  { key: 'tip1', icon: 'leaf-outline' }, // "Fill the frame with one leaf"
  { key: 'tip2', icon: 'sunny-outline' }, // "Use daylight, avoid deep shadow"
  { key: 'tip3', icon: 'image-outline' }, // "Keep other leaves out of the photo" (a clean background)
];

/** Size and thickness of the corner marks of the framing guide. */
const CORNER_SIZE = 32;
const CORNER_WIDTH = 4;
const CORNER_RADIUS = 16;

/** One corner mark of the framing guide (an "L" in the given corner of its parent). */
function Corner({ position }: { position: 'tl' | 'tr' | 'bl' | 'br' }) {
  const isTop = position[0] === 't';
  const isLeft = position[1] === 'l';

  return (
    <View
      style={{
        position: 'absolute',
        width: CORNER_SIZE,
        height: CORNER_SIZE,
        top: isTop ? 0 : undefined,
        bottom: isTop ? undefined : 0,
        left: isLeft ? 0 : undefined,
        right: isLeft ? undefined : 0,
        borderColor: colors.white,
        borderTopWidth: isTop ? CORNER_WIDTH : 0,
        borderBottomWidth: isTop ? 0 : CORNER_WIDTH,
        borderLeftWidth: isLeft ? CORNER_WIDTH : 0,
        borderRightWidth: isLeft ? 0 : CORNER_WIDTH,
        borderTopLeftRadius: isTop && isLeft ? CORNER_RADIUS : 0,
        borderTopRightRadius: isTop && !isLeft ? CORNER_RADIUS : 0,
        borderBottomLeftRadius: !isTop && isLeft ? CORNER_RADIUS : 0,
        borderBottomRightRadius: !isTop && !isLeft ? CORNER_RADIUS : 0,
      }}
    />
  );
}

/** Dimmed cover over the whole screen while a photo is being scanned; it also blocks taps. */
function ScanningOverlay({ label }: { label: string }) {
  return (
    <View
      style={StyleSheet.absoluteFill}
      accessibilityLiveRegion="polite"
      className="items-center justify-center bg-black/70 px-8"
    >
      <ActivityIndicator size="large" color={colors.white} />
      <Text className="mt-4 text-center text-base font-semibold text-white">{label}</Text>
    </View>
  );
}

export default function CameraScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { t } = useLanguage();
  const cameraRef = useRef<CameraView>(null);

  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [isCapturing, setIsCapturing] = useState(false);
  const [isCameraReady, setIsCameraReady] = useState(false);
  // The gallery is opening / open.
  const [isOpeningGallery, setIsOpeningGallery] = useState(false);
  const [screen, setScreen] = useState<ScreenState>({ name: 'camera' });
  const isScanning = screen.name === 'scanning';

  // The photo being scanned, with what has already got through for it (the upload), so
  // "Try again" re-scans the same photo without uploading it twice.
  const lastPhotoRef = useRef<{ uri: string; source: PhotoSource; attempt: ScanPhotoAttempt } | null>(
    null
  );
  // A scan that ends after the farmer has left this screen must not navigate anywhere.
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Load the on-device model while the farmer frames the leaf, so an offline scan is quick.
  useEffect(() => {
    warmUpOnDeviceModel();
  }, []);

  // Android Back does nothing while a scan runs: leaving would lose the result.
  useEffect(() => {
    if (!isScanning) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [isScanning]);

  /** Back to the live camera (its view starts over when it was replaced by another state). */
  function backToCamera() {
    setIsCameraReady(false);
    setScreen({ name: 'camera' });
  }

  /**
   * Scans a photo right away and moves on to whatever the result calls for.
   * `attempt` is shared by every try for the same photo (see lastPhotoRef).
   */
  async function runScan(uri: string, source: PhotoSource, attempt: ScanPhotoAttempt) {
    lastPhotoRef.current = { uri, source, attempt };
    setScreen({ name: 'scanning' });

    try {
      const outcome = await scanPhoto(uri, user?.id, attempt);
      if (!isMountedRef.current) return;

      if (outcome.kind === 'savedOffline') {
        setScreen({ name: 'savedOffline', uri });
        return;
      }

      // replace, not push: Back from Diagnosis then goes to where the farmer came from
      // (the tabs), not to the camera or a loading screen.
      goToDiagnosis(router, outcome.scan, { replace: true });
    } catch (error) {
      if (!isMountedRef.current) return;

      // Not a corn leaf: its own screen, with its own text. Nothing was saved.
      if (isInvalidImageError(error)) {
        setScreen({ name: 'invalid', uri, source });
        return;
      }

      console.log('[camera] Scan failed:', error);
      setScreen({
        name: 'failed',
        uri,
        message: getErrorMessage(error, t.scanError.fallbackMessage, t.apiErrors),
      });
    }
  }

  /** "Try again" on the error screen: the same photo, the same upload if it got through. */
  function handleTryAgain() {
    const photo = lastPhotoRef.current;
    if (!photo) return backToCamera();
    void runScan(photo.uri, photo.source, photo.attempt);
  }

  // ---------- Screens that replace the camera ----------
  // The photo failed the corn-leaf check (either check, on the phone or the server): one
  // shared full-screen state with no way to go on with this photo. Which buttons come
  // first depends on where the photo came from.
  if (screen.name === 'invalid') {
    return (
      <InvalidImageError
        imageUri={screen.uri}
        source={screen.source}
        onBack={() => router.back()}
        onUseCamera={backToCamera}
        onUseGallery={handleChooseFromGallery}
        isOpeningGallery={isOpeningGallery}
      />
    );
  }

  if (screen.name === 'failed') {
    return (
      <ScanFailed
        imageUri={screen.uri}
        message={screen.message}
        onBack={() => router.back()}
        onTryAgain={handleTryAgain}
        onTakeAnother={backToCamera}
      />
    );
  }

  if (screen.name === 'savedOffline') {
    return (
      <SavedOffline
        imageUri={screen.uri}
        onScanAnother={backToCamera}
        onBackToHome={() => router.replace('/home')}
      />
    );
  }

  /** Still loading the current permission status. */
  if (!permission) {
    return (
      <View className="flex-1 items-center justify-center bg-black">
        <ActivityIndicator size="large" color={colors.white} />
      </View>
    );
  }

  /** Permission not granted yet, or denied. */
  if (!permission.granted) {
    return (
      <SafeAreaView className="flex-1 bg-white" edges={['top', 'bottom']}>
        {/* White screen: dark status-bar icons (the app default is light). */}
        <StatusBar style="dark" />
        <View className="flex-1 items-center justify-center px-8">
          <View className="h-20 w-20 items-center justify-center rounded-3xl bg-leaf-50">
            <Text className="text-3xl">📷</Text>
          </View>

          <Text className="mt-6 text-center text-xl font-bold text-gray-900">
            {t.camera.permissionTitle}
          </Text>

          <Text className="mt-2 text-center text-sm text-gray-500">
            {t.camera.permissionMessage}
          </Text>

          {/* canAskAgain is false once the user has permanently
              denied, so we send them to system settings instead. */}
          {permission.canAskAgain ? (
            <Pressable
              onPress={requestPermission}
              className="mt-8 w-full items-center rounded-xl bg-leaf-600 py-4 active:bg-leaf-700"
            >
              <Text className="text-base font-semibold text-white">
                {t.camera.allowAccess}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => Linking.openSettings()}
              className="mt-8 w-full items-center rounded-xl bg-leaf-600 py-4 active:bg-leaf-700"
            >
              <Text className="text-base font-semibold text-white">
                {t.camera.openSettings}
              </Text>
            </Pressable>
          )}

          <ActionButton
            onPress={handleChooseFromGallery}
            disabled={isOpeningGallery || isScanning}
            label={t.scan.chooseFromGallery}
            className="mt-3 w-full"
          />

          <Pressable onPress={() => router.back()} className="mt-3 py-3">
            <Text className="text-sm text-gray-500">{t.camera.goBack}</Text>
          </Pressable>
        </View>

        {isScanning && <ScanningOverlay label={t.scan.analyzing} />}
      </SafeAreaView>
    );
  }

  /** Take the photo, then scan it straight away (no review step). */
  async function handleCapture() {
    if (!cameraRef.current || isCapturing || isScanning || !isCameraReady) {
      return;
    }

    setIsCapturing(true);

    let uri: string | undefined;
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.8,
        skipProcessing: false,
      });
      uri = photo?.uri;
    } catch (error) {
      console.error('[camera] Capture failed:', error);
    } finally {
      setIsCapturing(false);
    }

    // Nothing awaits between the lines above and runScan's first setScreen, so the shutter
    // is never enabled again before the scanning state has taken over.
    if (uri) await runScan(uri, 'camera', {});
  }

  /** Pick a photo from the gallery instead of taking one, then scan it straight away. */
  async function handleChooseFromGallery() {
    if (isOpeningGallery || isCapturing || isScanning) return;

    setIsOpeningGallery(true);

    let uri: string | null = null;
    try {
      uri = await pickFromGallery(t.scan);
    } finally {
      setIsOpeningGallery(false);
    }

    if (uri) await runScan(uri, 'gallery', {});
  }

  return (
    <View className="flex-1 bg-black">
      {/* CameraView does not accept children - the controls are an
          absolutely-positioned overlay sibling on top of it. */}
      <CameraView
        ref={cameraRef}
        facing={facing}
        style={StyleSheet.absoluteFill}
        onCameraReady={() => setIsCameraReady(true)}
      />

      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <SafeAreaView className="flex-1" edges={['top', 'bottom']} pointerEvents="box-none">
          {/* ---------- Top bar ---------- */}
          <View className="flex-row items-center justify-between px-5 pt-2">
            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              accessibilityLabel={t.common.back}
              className="h-10 w-10 items-center justify-center rounded-full bg-black/50 active:bg-black/70"
            >
              <Ionicons name="close" size={22} color={colors.white} />
            </Pressable>

            <Text accessibilityRole="header" className="text-sm font-medium text-white">
              {t.scan.title}
            </Text>

            <Pressable
              onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
              hitSlop={8}
              className="h-10 w-10 items-center justify-center rounded-full bg-black/50 active:bg-black/70"
            >
              <Ionicons name="camera-reverse-outline" size={22} color={colors.white} />
            </Pressable>
          </View>

          {/* ---------- Corn-only note + photo tips ----------
              A small overlay, moved here from the old Scan screen: this is where the
              farmer now picks (camera or gallery) and frames the leaf, so it is the
              one place every farmer sees the corn-only note. The note is information,
              not an error, so it is amber with an "i" (red is for real errors). */}
          <View className="mx-5 mt-3 overflow-hidden rounded-2xl" pointerEvents="none">
            <View className="flex-row items-start bg-[#FFF6E0] px-4 py-2.5">
              <Ionicons
                name="information-circle"
                size={16}
                color="#9A6B00"
                style={{ marginTop: 1 }}
              />
              <View className="ml-2 flex-1">
                <Text className="text-[12.5px] font-bold text-[#7A5600]">
                  {t.scan.cornOnlyTitle}
                </Text>
                <Text className="text-[12px] leading-4 text-[#7A5600]">
                  {t.scan.cornOnlyBody}
                </Text>
              </View>
            </View>

            <View className="bg-black/55 px-4 py-3">
              {PHOTO_TIPS.map(({ key, icon }, index) => (
                <View key={key} className={`flex-row items-center ${index > 0 ? 'mt-1.5' : ''}`}>
                  <Ionicons name={icon} size={14} color={colors.leaf[300]} />
                  <Text className="ml-2 flex-1 text-[12.5px] text-white">{t.scan[key]}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* ---------- Framing guide ---------- */}
          <View className="flex-1 items-center justify-center" pointerEvents="none">
            {/* maxHeight keeps it clear of the tips on a short screen. */}
            <View
              className="aspect-square w-4/5 rounded-3xl border border-white/25"
              style={{ maxHeight: '100%' }}
            >
              <Corner position="tl" />
              <Corner position="tr" />
              <Corner position="bl" />
              <Corner position="br" />
            </View>
          </View>

          {/* ---------- Gallery + shutter ----------
              Three equal slots so the shutter stays centred: gallery on the
              left, the right one is empty. The captions share a row so they
              line up under their buttons. */}
          <View className="px-6 pb-6">
            <View className="flex-row items-center justify-between">
              <View className="w-24 items-center">
                <Pressable
                  onPress={handleChooseFromGallery}
                  disabled={isOpeningGallery || isCapturing || isScanning}
                  accessibilityRole="button"
                  accessibilityLabel={t.scan.chooseFromGallery}
                  className={`h-12 w-12 items-center justify-center rounded-full bg-black/50 active:bg-black/70 ${
                    isOpeningGallery ? 'opacity-60' : ''
                  }`}
                >
                  <Ionicons name="images-outline" size={22} color={colors.white} />
                </Pressable>
              </View>

              <Pressable
                onPress={handleCapture}
                disabled={isCapturing || isScanning || !isCameraReady}
                accessibilityRole="button"
                accessibilityLabel={t.camera.tapToCapture}
                className="h-20 w-20 items-center justify-center rounded-full border-4 border-white/60"
              >
                {isCapturing ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <View className="h-16 w-16 rounded-full bg-white" />
                )}
              </Pressable>

              <View className="w-24" />
            </View>

            <View className="mt-2 flex-row items-start justify-between">
              <Text numberOfLines={2} className="w-24 text-center text-[11px] text-white/80">
                {t.scan.chooseFromGallery}
              </Text>
              <Text className="text-xs text-white/70">
                {isCameraReady ? t.camera.tapToCapture : t.camera.starting}
              </Text>
              <View className="w-24" />
            </View>
          </View>
        </SafeAreaView>
      </View>

      {isScanning && <ScanningOverlay label={t.scan.analyzing} />}
    </View>
  );
}
