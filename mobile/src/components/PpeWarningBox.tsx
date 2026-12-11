/**
 * Safety box shown under every chemical-level (Level 4) treatment, so a
 * pesticide is never shown without its protective gear.
 *
 * It is tied to the treatment's control level, not to its text - a
 * chemical treatment the CAO adds later gets the box too. All wording is
 * in `t.treatmentLevels.ppe` (English + Cebuano), and the "no cocktails"
 * line lives here, not in the treatment text.
 *
 * The admin platform has the same box (admin-web/src/components/PpeWarning.tsx);
 * keep the two in step.
 */

import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useLanguage } from '../context/LanguageContext';

const DANGER = '#D64545';
const DANGER_DARK = '#A32626';

export function PpeWarningBox() {
  const { t } = useLanguage();
  const ppe = t.treatmentLevels.ppe;
  const gear = [
    ppe.gear.gloves,
    ppe.gear.mask,
    ppe.gear.longSleeves,
    ppe.gear.boots,
    ppe.gear.eyeProtection,
  ];

  return (
    <View
      accessibilityRole="alert"
      className="rounded-xl border-2 bg-[#FBEAEA] px-4 py-3"
      style={{ borderColor: DANGER }}
    >
      <View className="flex-row items-center">
        <Ionicons name="warning" size={18} color={DANGER} />
        <Text
          className="ml-2 flex-1 text-[12px] font-extrabold tracking-wide"
          style={{ color: DANGER_DARK }}
        >
          {ppe.title}
        </Text>
      </View>

      <Text className="mt-2.5 text-[12.5px] font-bold" style={{ color: DANGER_DARK }}>
        {ppe.wearLabel}
      </Text>
      <View className="mt-1.5 flex-row flex-wrap gap-1.5">
        {gear.map((item) => (
          <View
            key={item}
            className="rounded-full border border-[#F2C4C4] bg-white px-2.5 py-1"
          >
            <Text className="text-[12px] font-semibold" style={{ color: DANGER_DARK }}>
              {item}
            </Text>
          </View>
        ))}
      </View>

      <View className="mt-2.5 gap-1">
        <WarningLine text={ppe.washAfterUse} />
        <WarningLine text={ppe.followLabel} />
        <WarningLine text={ppe.noCocktail} bold />
      </View>
    </View>
  );
}

function WarningLine({ text, bold }: { text: string; bold?: boolean }) {
  return (
    <View className="flex-row">
      <Text className="text-[12.5px]" style={{ color: DANGER }}>
        •
      </Text>
      <Text
        className={`ml-2 flex-1 text-[12.5px] leading-5 ${bold ? 'font-bold' : 'font-medium'}`}
        style={{ color: DANGER_DARK }}
      >
        {text}
      </Text>
    </View>
  );
}
