/**
 * The resistant-variety table for one disease, shown inside a
 * <CollapsibleSection> (the dropdown with the down arrow: collapsed by
 * default, tap to show, tap again to hide). Rows come from
 * src/data/resistantVarieties.ts; the column titles and each row's
 * description follow the app language.
 *
 * Three columns - Variety | Description | Source/Reference - that share
 * the screen width, so the text wraps on a small phone instead of
 * scrolling sideways.
 */

import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { varietiesFor } from '../data/resistantVarieties';
import { useLanguage } from '../context/LanguageContext';

/** Column widths: Variety and Source are narrow, Description takes the rest. */
const COLUMN_CLASS = {
  variety: 'w-[27%] px-3 py-2.5',
  description: 'flex-1 px-3 py-2.5',
  source: 'w-[22%] px-3 py-2.5',
} as const;

function HeaderCell({ className, children }: { className: string; children: ReactNode }) {
  return (
    <View className={className}>
      <Text className="text-[11px] font-bold text-[#5B8A6B]">{children}</Text>
    </View>
  );
}

export function VarietyTable({ classLabel }: { classLabel: string }) {
  const { t, language } = useLanguage();
  const d = t.diseaseDetail;
  const rows = varietiesFor(classLabel);

  if (rows.length === 0) {
    return (
      <Text className="px-4 py-3 text-[13px] leading-5 text-[#6C8073]">{d.noVarieties}</Text>
    );
  }

  return (
    <View>
      <View className="flex-row bg-[#E7F4EA]">
        <HeaderCell className={COLUMN_CLASS.variety}>{d.varietyColumns.variety}</HeaderCell>
        <HeaderCell className={COLUMN_CLASS.description}>{d.varietyColumns.description}</HeaderCell>
        <HeaderCell className={COLUMN_CLASS.source}>{d.varietyColumns.source}</HeaderCell>
      </View>

      {rows.map((row, i) => (
        <View key={`${row.name}-${i}`} className="flex-row border-t border-[#EEF5EF]">
          <View className={COLUMN_CLASS.variety}>
            <Text className="text-[12.5px] font-bold leading-5 text-[#16241B]">{row.name}</Text>
          </View>
          <View className={COLUMN_CLASS.description}>
            <Text className="text-[12.5px] leading-5 text-[#16241B]">
              {row.description[language]}
            </Text>
          </View>
          <View className={COLUMN_CLASS.source}>
            <Text className="text-[12.5px] leading-5 text-[#16241B]">{row.source}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}
