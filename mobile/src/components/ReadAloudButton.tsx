/**
 * "Read Aloud" button: reads `text` out loud with the phone's own speech
 * engine (works offline - see utils/tts.ts), and turns into "Stop" while it
 * is reading.
 *
 *   <ReadAloudButton text={speechText} language={language} />
 *
 * Pass the text the screen is showing, built with the helpers in
 * utils/speechText.ts, in the language the screen is showing. Markdown,
 * bullets and emojis are removed before it is spoken.
 *
 * Only one reading runs in the whole app: starting this one stops any
 * other button's, and that button goes back to "Read Aloud" by itself.
 * The reading also stops when the farmer leaves the screen or the app
 * goes to the background.
 */

import { useCallback, useId } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  StyleProp,
  Text,
  ToastAndroid,
  ViewStyle,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { brand } from '../constants/theme';
import { Language, TRANSLATIONS } from '../i18n/translations';
import { startReading, stopReadingIf, useIsReading } from '../utils/tts';

const STOP_COLOR = '#D64545';

export interface ReadAloudButtonProps {
  /** What to read. Nothing is rendered when there is nothing to read. */
  text: string;
  language: Language;
  style?: StyleProp<ViewStyle>;
}

/** A short message that does not block the screen: a toast on Android, an alert on iOS. */
function showMessage(message: string): void {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.LONG);
  else Alert.alert(message);
}

export function ReadAloudButton({ text, language, style }: ReadAloudButtonProps) {
  const id = useId();
  const isReading = useIsReading(id);
  const labels = TRANSLATIONS[language].readAloud;

  // Leaving the screen (back, another tab, a new screen on top) or closing
  // it must not leave the voice talking over the next screen. Only this
  // button's own reading is stopped.
  useFocusEffect(
    useCallback(() => {
      return () => stopReadingIf(id);
    }, [id]),
  );

  if (text.trim() === '') return null;

  const onPress = () => {
    if (isReading) {
      stopReadingIf(id);
      return;
    }
    void startReading({
      id,
      text,
      language,
      onUnavailable: () => showMessage(labels.unavailable),
    });
  };

  const label = isReading ? labels.stopLabel : labels.label;

  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={isReading ? labels.stopHint : labels.readHint}
      accessibilityState={{ selected: isReading }}
      className={`h-9 flex-row items-center rounded-full px-3 active:opacity-80 ${
        isReading ? 'bg-[#FBEAEA]' : 'bg-[#E7F4EA]'
      }`}
      style={style}
    >
      <Ionicons
        name={isReading ? 'stop-circle' : 'volume-high'}
        size={18}
        color={isReading ? STOP_COLOR : brand.accent}
      />
      <Text
        numberOfLines={1}
        className="ml-1.5 text-[12.5px] font-bold"
        style={{ color: isReading ? STOP_COLOR : '#2F6D46' }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
