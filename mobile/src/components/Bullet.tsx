import { View, Text } from 'react-native';

import { FormattedText } from './FormattedText';

/**
 * `scale` multiplies the text size (1 = normal). The Disease detail screen
 * passes its pinch-to-zoom text scale; everywhere else it stays 1.
 */
export function Bullet({ text, scale = 1 }: { text: string; scale?: number }) {
  return (
    <View className="flex-row">
      <Text className="text-[13px] text-[#2F6D46]" style={{ fontSize: 13 * scale }}>
        •
      </Text>
      <FormattedText
        value={text}
        className="ml-2 flex-1 text-[13px] leading-5 text-[#6C8073]"
        style={{ fontSize: 13 * scale, lineHeight: 20 * scale }}
      />
    </View>
  );
}
