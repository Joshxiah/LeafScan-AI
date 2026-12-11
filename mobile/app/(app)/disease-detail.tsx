/**
 * Disease detail.
 *
 * Route: /disease-detail?data=<json>
 *
 * Opened from the Disease Library. The full disease object is
 * passed through the route params as JSON so this screen needs
 * no second network call.
 */

import { useMemo, useRef, useState } from 'react';
import { View, Text, Image, Pressable, ScrollView } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';

import { Disease, DiseaseTreatment } from '../../src/types';
import { Bullet } from '../../src/components/Bullet';
import { CollapsibleSection } from '../../src/components/CollapsibleSection';
import { ControlLevelPill } from '../../src/components/ControlLevelPill';
import { FormattedText } from '../../src/components/FormattedText';
import { PpeWarningBox } from '../../src/components/PpeWarningBox';
import { ReadAloudButton } from '../../src/components/ReadAloudButton';
import { VarietyTable } from '../../src/components/VarietyTable';
import ZoomableImageModal from '../../src/components/ZoomableImageModal';
import { useLanguage } from '../../src/context/LanguageContext';
import { varietiesFor } from '../../src/data/resistantVarieties';
import { brand } from '../../src/constants/theme';
import { diseaseImage } from '../../src/constants/diseaseImages';
import { splitDescription, toBullets } from '../../src/utils/diseaseText';
import { buildDiseaseInfoSpeech, buildTreatmentSpeech } from '../../src/utils/speechText';

/** How far the text can be pinched smaller / bigger (1 = normal size). */
const MIN_TEXT_SCALE = 0.85;
const MAX_TEXT_SCALE = 2.2;

/** Groups consecutive treatments that share a control level under one pill. */
function groupByLevel(treatments: DiseaseTreatment[]): DiseaseTreatment[][] {
  const groups: DiseaseTreatment[][] = [];
  for (const treatment of treatments) {
    const last = groups[groups.length - 1];
    if (last && treatment.controlLevel && last[0].controlLevel === treatment.controlLevel) {
      last.push(treatment);
    } else {
      groups.push([treatment]);
    }
  }
  return groups;
}

export default function DiseaseDetailScreen() {
  const router = useRouter();
  const { t, language } = useLanguage();
  const insets = useSafeAreaInsets();
  const { data } = useLocalSearchParams<{ data?: string }>();
  const [zoomOpen, setZoomOpen] = useState(false);
  // Whether the "Resistant varieties" dropdown is open: "Read Aloud" only
  // reads that table while it is.
  const [varietiesOpen, setVarietiesOpen] = useState(false);

  // Pinch anywhere on the text to make it bigger or smaller. The text re-flows
  // (instead of being stretched like a photo), so a farmer can read it comfortably.
  // The photo has its own full-screen zoom (ZoomableImageModal). Works on Android
  // and iOS: it is a gesture-handler pinch, not ScrollView's iOS-only zoom.
  const [textScale, setTextScale] = useState(1);
  const textScaleRef = useRef(1);
  const pinchStartScale = useRef(1);
  const textPinch = useMemo(
    () =>
      Gesture.Pinch()
        .runOnJS(true)
        .onStart(() => {
          pinchStartScale.current = textScaleRef.current;
        })
        .onUpdate((event) => {
          // Steps of 0.05, so the screen is not re-drawn on every tiny movement.
          const next = Math.round(
            Math.min(Math.max(pinchStartScale.current * event.scale, MIN_TEXT_SCALE), MAX_TEXT_SCALE) * 20,
          ) / 20;
          if (next !== textScaleRef.current) {
            textScaleRef.current = next;
            setTextScale(next);
          }
        }),
    [],
  );
  const resetTextScale = () => {
    textScaleRef.current = 1;
    setTextScale(1);
  };
  /** Style that scales a base font size (and line height) by the pinch zoom. */
  const z = (size: number, lineHeight?: number) => ({
    fontSize: size * textScale,
    ...(lineHeight ? { lineHeight: lineHeight * textScale } : null),
  });

  const disease = useMemo<Disease | null>(() => {
    if (!data) return null;
    try {
      return JSON.parse(data) as Disease;
    } catch {
      return null;
    }
  }, [data]);

  if (!disease) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-white px-8">
        {/* White screen: dark status-bar icons (the normal view below is light-on-green). */}
        <StatusBar style="dark" />
        <Text className="text-center text-[14px] text-[#6C8073]">
          {t.diseaseDetail.couldNotLoad}
        </Text>
        <Pressable onPress={() => router.back()} className="mt-4">
          <Text className="text-[14px] font-bold text-[#2F6D46]">
            {t.diseaseDetail.goBack}
          </Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const symptoms = toBullets(disease.symptoms);
  const { description, favorable } = splitDescription(disease.description);

  // The resistant-variety dropdown (one table per disease) goes right under
  // the Level 1 (prevention) "Resistant Varieties" card; failing that, after
  // the last card. Healthy leaves, and a disease with no table rows yet
  // (southern rust), show no dropdown. (Compared as strings so this does not
  // depend on the ControlLevel type.)
  const treatmentGroups = groupByLevel(disease.treatments);
  const showVarieties =
    !disease.isHealthy
    && treatmentGroups.length > 0
    && varietiesFor(disease.classLabel).length > 0;
  const groupAt = (level: string) =>
    treatmentGroups.findIndex((g) => (g[0].controlLevel as string | null) === level);
  const varietiesAfter = groupAt('prevention') >= 0
    ? groupAt('prevention')
    : treatmentGroups.length - 1;

  // What "Read Aloud" says. Built from the same data and translations as the
  // screen: the top button reads the disease information, the one in the
  // Treatment section reads the treatment (levels, how to apply, PPE reminder,
  // and the variety table only while its dropdown is open).
  const infoSpeech = buildDiseaseInfoSpeech(disease, t);
  const treatmentSpeech = buildTreatmentSpeech({
    t,
    language,
    disease,
    groups: treatmentGroups,
    varietiesAfter: showVarieties ? varietiesAfter : -1,
    varietiesOpen,
  });

  return (
    <SafeAreaView className="flex-1 bg-[#F5FAF6]" edges={['bottom']}>
      <StatusBar style="light" />

      {/* Status-bar strip in the same green as the other headers (it was the pale page colour). */}
      <View className="bg-[#2F6D46]" style={{ height: insets.top }} />

      {/* A Gesture root of its own: the app has none at the top level. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
      <GestureDetector gesture={textPinch}>
      <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerClassName="pb-10"
        showsVerticalScrollIndicator={false}
      >
        {/* ---------- Image header ---------- */}
        <View className="h-56 bg-[#E7F4EA]">
          {/* Tap the photo to open it full-screen and zoom. */}
          <Pressable
            onPress={() => setZoomOpen(true)}
            accessibilityRole="imagebutton"
            accessibilityLabel="Zoom photo"
            className="h-full w-full"
          >
            <Image
              source={diseaseImage(disease.classLabel)}
              style={{ width: '100%', height: '100%' }}
              resizeMode="cover"
            />
            {/* Hint that the photo is tappable; sits above the card's rounded overlap. */}
            <View
              pointerEvents="none"
              className="absolute bottom-9 right-4 h-9 w-9 items-center justify-center rounded-full bg-black/40"
            >
              <Ionicons name="expand" size={18} color="#ffffff" />
            </View>
          </Pressable>

          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close"
            className="absolute right-5 top-4 h-9 w-9 items-center justify-center rounded-full bg-white/80"
          >
            <Ionicons name="close" size={20} color={brand.ink} />
          </Pressable>
        </View>

        {/* ---------- Content ---------- */}
        <View className="-mt-6 rounded-t-3xl bg-white px-6 pt-6">
          <View className="flex-row items-center">
            <Ionicons name="leaf" size={20} color={brand.accent} />
            <Text className="ml-2 flex-1 text-xl font-extrabold text-[#16241B]" style={z(20)}>
              {disease.displayName}
            </Text>
            <ReadAloudButton text={infoSpeech} language={language} style={{ marginLeft: 12 }} />
          </View>

          {disease.scientificName ? (
            <Text className="mt-1 text-[12px] italic text-[#9BAAA1]" style={z(12)}>
              {disease.scientificName.replace(/\*/g, '')}
            </Text>
          ) : null}

          {description ? (
            <FormattedText
              value={description}
              className="mt-3 text-[13px] leading-5 text-[#6C8073]"
              style={z(13, 20)}
            />
          ) : null}

          {/* ---------- Symptoms ---------- */}
          {symptoms.length > 0 && (
            <View className="mt-6">
              <Text className="text-[11px] font-bold tracking-wide text-[#9BAAA1]" style={z(11)}>
                {t.diseaseDetail.symptoms}
              </Text>
              <View className="mt-2 gap-1.5">
                {symptoms.map((line, i) => (
                  <Bullet key={i} text={line} scale={textScale} />
                ))}
              </View>
            </View>
          )}

          {/* ---------- Favorable conditions ---------- */}
          {favorable.length > 0 && (
            <View className="mt-6">
              <Text className="text-[11px] font-bold tracking-wide text-[#9BAAA1]" style={z(11)}>
                {t.diseaseDetail.favorableConditions}
              </Text>
              <View className="mt-2 gap-1.5">
                {favorable.map((line, i) => (
                  <Bullet key={i} text={line} scale={textScale} />
                ))}
              </View>
            </View>
          )}

          {/* ---------- Treatment ---------- */}
          <View className="mt-6">
            <View className="flex-row items-center justify-between">
              <Text className="text-[11px] font-bold tracking-wide text-[#9BAAA1]" style={z(11)}>
                {t.diseaseDetail.treatment}
              </Text>
              <ReadAloudButton text={treatmentSpeech} language={language} />
            </View>

            {disease.treatments.length === 0 ? (
              <Text className="mt-2 text-[13px] leading-5 text-[#6C8073]" style={z(13, 20)}>
                {t.diseaseDetail.noTreatmentYet}
              </Text>
            ) : (
              <View className="mt-2 gap-4">
                {treatmentGroups.map((group, groupIndex) => (
                  <View key={group[0].id} className="gap-3">
                    {group[0].controlLevel ? (
                      <ControlLevelPill level={group[0].controlLevel} />
                    ) : null}
                    {group.map((treatment) => (
                      <View key={treatment.id}>
                        <Text className="text-[13px] font-bold text-[#16241B]" style={z(13)}>
                          {treatment.title}
                        </Text>
                        <Text
                          className="mt-1 text-[13px] leading-5 text-[#6C8073]"
                          style={z(13, 20)}
                        >
                          {treatment.recommendationText}
                        </Text>
                        {treatment.applicationMethod ? (
                          <Text
                            className="mt-1 text-[12px] leading-5 text-[#9BAAA1]"
                            style={z(12, 20)}
                          >
                            {t.diseaseDetail.howToApply}
                            {treatment.applicationMethod}
                          </Text>
                        ) : null}
                      </View>
                    ))}
                    {/* Every chemical (Level 4) group ends with the PPE warning box. */}
                    {group[0].controlLevel === 'chemical' ? <PpeWarningBox /> : null}
                    {showVarieties && groupIndex === varietiesAfter ? (
                      <CollapsibleSection
                        title={t.diseaseDetail.resistantVarieties}
                        onOpenChange={setVarietiesOpen}
                      >
                        <VarietyTable classLabel={disease.classLabel} />
                      </CollapsibleSection>
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>
      </ScrollView>
      </View>
      </GestureDetector>

      {textScale !== 1 ? (
        <Pressable
          onPress={resetTextScale}
          accessibilityRole="button"
          accessibilityLabel={t.diseaseDetail.resetTextSize}
          className="absolute bottom-6 right-5 flex-row items-center rounded-full bg-[#16241B]/85 px-4 py-2.5 active:opacity-80"
        >
          <Ionicons name="text" size={16} color="#ffffff" />
          <Text className="ml-2 text-[12px] font-bold text-white">
            {Math.round(textScale * 100)}% · {t.diseaseDetail.resetTextSize}
          </Text>
        </Pressable>
      ) : null}
      </GestureHandlerRootView>

      <ZoomableImageModal
        visible={zoomOpen}
        source={diseaseImage(disease.classLabel)}
        onClose={() => setZoomOpen(false)}
      />
    </SafeAreaView>
  );
}
