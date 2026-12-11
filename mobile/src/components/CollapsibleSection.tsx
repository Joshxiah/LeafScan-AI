/**
 * A titled dropdown: a header row (title on the left, small arrow on the
 * right) that shows or hides its children when tapped.
 *
 *   <CollapsibleSection title="Resistant varieties"> ...table... </CollapsibleSection>
 *
 * Starts collapsed. The whole header row is the tap target (at least
 * 44 px tall, so it is easy to press in the field). The arrow rotates
 * instead of swapping icons, and the content opens with a short
 * LayoutAnimation - both built in / already installed, nothing new.
 */

import { ReactNode, useEffect, useState } from 'react';
import { LayoutAnimation, Pressable, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';

import { brand } from '../constants/theme';

/** 44 x 44 around the 20 px arrow, so the arrow itself is an easy target too. */
const ARROW_BOX = {
  width: 44,
  height: 44,
  alignItems: 'center',
  justifyContent: 'center',
} as const;

interface CollapsibleSectionProps {
  title: string;
  children: ReactNode;
  /** Open on first render. The default is collapsed. */
  defaultOpen?: boolean;
  /** Called with the new state whenever the farmer opens or closes it. */
  onOpenChange?: (isOpen: boolean) => void;
}

export function CollapsibleSection({
  title,
  children,
  defaultOpen = false,
  onOpenChange,
}: CollapsibleSectionProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  // 0 = arrow pointing down (closed), 1 = pointing up (open).
  const turn = useSharedValue(defaultOpen ? 1 : 0);
  useEffect(() => {
    turn.value = withTiming(isOpen ? 1 : 0, { duration: 200 });
  }, [isOpen, turn]);
  const arrowStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.value * 180}deg` }],
  }));

  function toggle() {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setIsOpen(!isOpen);
    onOpenChange?.(!isOpen);
  }

  return (
    <View className="overflow-hidden rounded-xl border border-[#DCEFE1] bg-white">
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: isOpen }}
        className="min-h-[44px] flex-row items-center justify-between pl-4 active:bg-[#F5FAF6]"
      >
        <Text className="flex-1 py-2 text-[13px] font-bold text-[#16241B]">{title}</Text>
        <Animated.View style={[ARROW_BOX, arrowStyle]}>
          <Ionicons name="chevron-down" size={20} color={brand.accent} />
        </Animated.View>
      </Pressable>

      {isOpen ? <View className="border-t border-[#EEF5EF]">{children}</View> : null}
    </View>
  );
}
