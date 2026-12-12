/**
 * Recommendations page for the CAO admin platform.
 *
 * Route: /recommendations
 *
 * The CAO authors every treatment recommendation here - add, edit,
 * activate / deactivate, or delete. Tapping "Recommendations" shows
 * the diseases first; picking one then shows only that disease's
 * recommendations, so two diseases' treatments never appear together.
 * The mobile app shows the ACTIVE ones after a diagnosis (via GET
 * /api/diseases); inactive ones are hidden there but stay visible on
 * this page so they can be brought back.
 *
 * Every recommendation is ONE record holding English and Cebuano text.
 * The English / Cebuano toggle (saved, shared with the Diseases page)
 * chooses which language the cards show; the add / edit form shows both
 * side by side. Cebuano is only ever what an admin typed - nothing is
 * translated automatically - and saving one language never changes the
 * other. Deactivate / Delete act on the whole record.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';

import { AdminLayout } from '../components/layout/AdminLayout';
import { ApiError } from '../services/api';
import * as recommendationService from '../services/recommendation.service';
import * as diseaseService from '../services/disease.service';
import { ControlLevelBadge } from '../components/ControlLevelBadge';
import { FormattedText } from '../components/FormattedText';
import { LanguageToggle } from '../components/LanguageToggle';
import { PpeWarning } from '../components/PpeWarning';
import { SciName } from '../components/SciName';
import { CONTROL_LEVELS } from '../constants/controlLevels';
import { useContentLanguage, type ContentLang } from '../hooks/useContentLanguage';
import type { RecommendationPayload } from '../services/recommendation.service';
import { localizedText, translationStatus } from '../utils/localizedText';
import type { ControlLevel, DiseaseInfo, RecommendationSummary } from '../types';

export function RecommendationsPage() {
  const [recommendations, setRecommendations] = useState<RecommendationSummary[] | null>(null);
  const [diseases, setDiseases] = useState<DiseaseInfo[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [lang] = useContentLanguage();
  const [selectedDiseaseId, setSelectedDiseaseId] = useState<number | null>(null);
  const [editing, setEditing] = useState<RecommendationSummary | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const load = useCallback(async () => {
    setErrorMessage(null);
    try {
      const list = await recommendationService.listRecommendations();
      setRecommendations(list);
    } catch (error) {
      setErrorMessage(
        error instanceof ApiError ? error.message : 'Could not load recommendations.'
      );
    }
  }, []);

  useEffect(() => {
    void load();
    diseaseService
      .listDiseases()
      .then(setDiseases)
      .catch(() => setDiseases([]));
  }, [load]);

  /** The diseases a CAO writes treatments for - the "healthy" class has none. */
  const treatableDiseases = useMemo(() => diseases.filter((d) => !d.isHealthy), [diseases]);

  const selectedDisease = useMemo(
    () => treatableDiseases.find((d) => d.id === selectedDiseaseId) ?? null,
    [treatableDiseases, selectedDiseaseId]
  );

  const recommendationsForSelected = useMemo(
    () => (recommendations ?? []).filter((rec) => rec.diseaseId === selectedDiseaseId),
    [recommendations, selectedDiseaseId]
  );

  return (
    <AdminLayout title="Recommendations">
      <div className="flex items-center justify-between">
        {selectedDisease ? (
          <button
            type="button"
            onClick={() => setSelectedDiseaseId(null)}
            className="text-sm font-medium text-leaf-700 hover:underline"
          >
            ← Back to diseases
          </button>
        ) : (
          <p className="text-sm text-gray-500">Select a disease to view its recommendations.</p>
        )}
        <div className="flex items-center gap-3">
          <LanguageToggle />
          <button
            type="button"
            onClick={() => setIsCreating(true)}
            className="rounded-lg bg-leaf-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-leaf-700"
          >
            + Add Recommendation
          </button>
        </div>
      </div>

      {/* ---------- Control-level legend ---------- */}
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 rounded-lg border border-gray-200 bg-white px-4 py-2.5">
        {CONTROL_LEVELS.map((info) => (
          <span key={info.level} className="flex items-center gap-1.5 text-xs text-gray-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: info.color }} />
            <span className="font-semibold">
              {info.step}. {info.label}
            </span>
            — {info.when}
          </span>
        ))}
      </div>

      {errorMessage && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
          <p className="text-sm text-red-700">{errorMessage}</p>
        </div>
      )}

      {!recommendations ? (
        <div className="mt-4 flex h-64 items-center justify-center">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-leaf-200 border-t-leaf-600" />
        </div>
      ) : !selectedDisease ? (
        <DiseaseSelector
          diseases={treatableDiseases}
          recommendations={recommendations}
          onSelect={setSelectedDiseaseId}
        />
      ) : (
        <div className="mt-4">
          <h2 className="text-sm font-semibold text-gray-900">
            {selectedDisease.displayName}
            <span className="ml-2 text-xs font-normal text-gray-400">
              {recommendationsForSelected.length} recommendation
              {recommendationsForSelected.length === 1 ? '' : 's'}
            </span>
          </h2>

          {recommendationsForSelected.length === 0 ? (
            <div className="mt-3 rounded-xl border border-dashed border-gray-200 bg-gray-50 px-4 py-16 text-center">
              <p className="text-sm text-gray-500">
                No treatment recommendations for this disease yet.
              </p>
              <p className="mt-1 text-xs text-gray-400">
                Use “Add Recommendation” to publish the first one.
              </p>
            </div>
          ) : (
            <div className="mt-2 grid gap-3 lg:grid-cols-2">
              {recommendationsForSelected.map((rec) => (
                <RecommendationCard
                  key={rec.id}
                  rec={rec}
                  lang={lang}
                  onEdit={() => setEditing(rec)}
                  onChanged={load}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {isCreating && (
        <RecommendationModal
          diseases={treatableDiseases}
          initialDiseaseId={selectedDiseaseId ?? undefined}
          onClose={() => setIsCreating(false)}
          onSaved={() => {
            setIsCreating(false);
            void load();
          }}
        />
      )}

      {editing && (
        <RecommendationModal
          diseases={treatableDiseases}
          existing={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </AdminLayout>
  );
}

function DiseaseSelector({
  diseases,
  recommendations,
  onSelect,
}: {
  diseases: DiseaseInfo[];
  recommendations: RecommendationSummary[];
  onSelect: (diseaseId: number) => void;
}) {
  if (diseases.length === 0) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-gray-200 bg-gray-50 px-4 py-16 text-center">
        <p className="text-sm text-gray-500">No diseases in the library yet.</p>
      </div>
    );
  }

  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-3">
      {diseases.map((disease) => {
        const count = recommendations.filter((rec) => rec.diseaseId === disease.id).length;
        return (
          <button
            key={disease.id}
            type="button"
            onClick={() => onSelect(disease.id)}
            className="rounded-xl border border-gray-200 bg-white p-5 text-left transition-colors hover:border-leaf-300 hover:bg-leaf-50"
          >
            <h3 className="text-base font-semibold text-gray-900">{disease.displayName}</h3>
            {disease.scientificName && (
              <p className="mt-0.5 text-xs text-gray-500">
                (<SciName value={disease.scientificName} />)
              </p>
            )}
            <p className="mt-3 text-xs font-medium text-leaf-700">
              {count} recommendation{count === 1 ? '' : 's'} →
            </p>
          </button>
        );
      })}
    </div>
  );
}

function RecommendationCard({
  rec,
  lang,
  onEdit,
  onChanged,
}: {
  rec: RecommendationSummary;
  lang: ContentLang;
  onEdit: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    setBusy(true);
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  }

  // Each field in the chosen language. In Cebuano, a field with no
  // Cebuano text shows the English one, greyed out - what the app does.
  const title = localizedText(rec.title, rec.titleCeb, lang);
  const description = localizedText(rec.recommendationText, rec.recommendationTextCeb, lang);
  const application = localizedText(rec.applicationMethod, rec.applicationMethodCeb, lang);
  const prevention = localizedText(rec.preventiveMeasures, rec.preventiveMeasuresCeb, lang);
  const translation =
    lang === 'ceb'
      ? translationStatus([
          [rec.title, rec.titleCeb],
          [rec.recommendationText, rec.recommendationTextCeb],
          [rec.applicationMethod, rec.applicationMethodCeb],
          [rec.preventiveMeasures, rec.preventiveMeasuresCeb],
        ])
      : 'complete';
  const dim = (field: { fallback: boolean }) => (field.fallback ? 'italic text-gray-400' : '');

  return (
    <div
      className={`rounded-xl border p-4 ${
        rec.isActive ? 'border-gray-200 bg-white' : 'border-gray-200 bg-gray-50'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`text-sm font-semibold text-gray-900 ${dim(title)}`}>
            <FormattedText value={title.text} />
          </p>
          <div className="mt-1">
            <ControlLevelBadge level={rec.controlLevel} lang={lang} />
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {!rec.isActive && (
            <span className="rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">
              Inactive
            </span>
          )}
          {translation !== 'complete' && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
              {translation === 'none' ? 'No Cebuano translation yet' : 'Cebuano incomplete'}
            </span>
          )}
        </div>
      </div>

      <p className={`mt-1 whitespace-pre-wrap text-sm text-gray-700 ${dim(description)}`}>
        <FormattedText value={description.text} />
      </p>
      {application.text && (
        <p className={`mt-2 text-xs text-gray-600 ${dim(application)}`}>
          <span className="font-semibold">{lang === 'ceb' ? 'Paagi sa paggamit: ' : 'Application: '}</span>
          <FormattedText value={application.text} />
        </p>
      )}
      {prevention.text && (
        <p className={`mt-1 text-xs text-gray-600 ${dim(prevention)}`}>
          <span className="font-semibold">{lang === 'ceb' ? 'Paglikay: ' : 'Prevention: '}</span>
          <FormattedText value={prevention.text} />
        </p>
      )}
      {rec.controlLevel === 'chemical' && <PpeWarning lang={lang} />}

      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onEdit}
          className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-40"
        >
          Edit
        </button>
        <button
          type="button"
          disabled={busy}
          title="Applies to the English and the Cebuano text together"
          onClick={() =>
            void run(() =>
              recommendationService.updateRecommendation(rec.id, { isActive: !rec.isActive })
            )
          }
          className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-40"
        >
          {rec.isActive ? 'Deactivate' : 'Reactivate'}
        </button>
        {askDelete ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => recommendationService.deleteRecommendation(rec.id))}
              className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-40"
            >
              Confirm delete
            </button>
            <button
              type="button"
              onClick={() => setAskDelete(false)}
              className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            title="Deletes the English and the Cebuano text together"
            onClick={() => setAskDelete(true)}
            className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
          >
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

const normalize = (value: string | null | undefined) => (value ?? '').trim();

function RecommendationModal({
  diseases,
  existing,
  initialDiseaseId,
  onClose,
  onSaved,
}: {
  diseases: DiseaseInfo[];
  existing?: RecommendationSummary;
  /** Pre-selects the disease being viewed when "Add Recommendation" is used from its page. */
  initialDiseaseId?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [diseaseId, setDiseaseId] = useState<number>(
    existing?.diseaseId ?? initialDiseaseId ?? diseases[0]?.id ?? 0
  );
  const [title, setTitle] = useState(existing?.title ?? '');
  const [titleCeb, setTitleCeb] = useState(existing?.titleCeb ?? '');
  const [text, setText] = useState(existing?.recommendationText ?? '');
  const [textCeb, setTextCeb] = useState(existing?.recommendationTextCeb ?? '');
  const [applicationMethod, setApplicationMethod] = useState(existing?.applicationMethod ?? '');
  const [applicationMethodCeb, setApplicationMethodCeb] = useState(
    existing?.applicationMethodCeb ?? ''
  );
  const [preventiveMeasures, setPreventiveMeasures] = useState(
    existing?.preventiveMeasures ?? ''
  );
  const [preventiveMeasuresCeb, setPreventiveMeasuresCeb] = useState(
    existing?.preventiveMeasuresCeb ?? ''
  );
  const [controlLevel, setControlLevel] = useState<ControlLevel | ''>(
    existing?.controlLevel ?? ''
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    if (!existing && !diseaseId) {
      setError('Pick a disease.');
      return;
    }
    if (title.trim().length < 2 || text.trim().length < 2) {
      setError(
        'The English title and recommendation text are required - the English app needs them. (Cebuano is optional.)'
      );
      return;
    }

    setIsSaving(true);
    try {
      if (existing) {
        // Send only what this admin actually changed, so saving one
        // language - or an edit made from a stale form - can never
        // overwrite the other language's text.
        const payload: RecommendationPayload = {};
        if (title.trim() !== normalize(existing.title)) payload.title = title.trim();
        if (text.trim() !== normalize(existing.recommendationText)) {
          payload.recommendationText = text.trim();
        }
        if (applicationMethod.trim() !== normalize(existing.applicationMethod)) {
          payload.applicationMethod = applicationMethod.trim();
        }
        if (preventiveMeasures.trim() !== normalize(existing.preventiveMeasures)) {
          payload.preventiveMeasures = preventiveMeasures.trim();
        }
        if (titleCeb.trim() !== normalize(existing.titleCeb)) payload.titleCeb = titleCeb.trim();
        if (textCeb.trim() !== normalize(existing.recommendationTextCeb)) {
          payload.recommendationTextCeb = textCeb.trim();
        }
        if (applicationMethodCeb.trim() !== normalize(existing.applicationMethodCeb)) {
          payload.applicationMethodCeb = applicationMethodCeb.trim();
        }
        if (preventiveMeasuresCeb.trim() !== normalize(existing.preventiveMeasuresCeb)) {
          payload.preventiveMeasuresCeb = preventiveMeasuresCeb.trim();
        }
        if ((controlLevel || null) !== existing.controlLevel) {
          payload.controlLevel = controlLevel || null;
        }

        if (Object.keys(payload).length > 0) {
          await recommendationService.updateRecommendation(existing.id, payload);
        }
      } else {
        await recommendationService.createRecommendation({
          diseaseId,
          title: title.trim(),
          recommendationText: text.trim(),
          applicationMethod: applicationMethod.trim() || undefined,
          preventiveMeasures: preventiveMeasures.trim() || undefined,
          titleCeb: titleCeb.trim() || undefined,
          recommendationTextCeb: textCeb.trim() || undefined,
          applicationMethodCeb: applicationMethodCeb.trim() || undefined,
          preventiveMeasuresCeb: preventiveMeasuresCeb.trim() || undefined,
          controlLevel: controlLevel || null,
        });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save this recommendation.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-gray-200 px-5 py-4">
          <h2 className="text-base font-semibold text-gray-900">
            {existing ? 'Edit Recommendation' : 'Add Recommendation'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto px-5 py-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                Disease
              </span>
              <select
                value={diseaseId}
                disabled={!!existing}
                onChange={(e) => setDiseaseId(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-leaf-500 focus:outline-none disabled:bg-gray-50 disabled:text-gray-500"
              >
                {existing ? (
                  <option value={existing.diseaseId}>{existing.diseaseName}</option>
                ) : (
                  diseases.map((disease) => (
                    <option key={disease.id} value={disease.id}>
                      {disease.displayName}
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                Control level (same in English and Cebuano)
              </span>
              <select
                value={controlLevel}
                onChange={(e) => setControlLevel(e.target.value as ControlLevel | '')}
                className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-leaf-500 focus:outline-none"
              >
                <option value="">Not a control step (e.g. seek local guidance)</option>
                {CONTROL_LEVELS.map((info) => (
                  <option key={info.level} value={info.level}>
                    Level {info.step} · {info.label} — {info.when}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {controlLevel === 'chemical' && (
            <div>
              <PpeWarning />
              <p className="mt-2 text-xs text-gray-600">
                Chemical advice rules, in English and in Cebuano: name the{' '}
                <span className="font-semibold">active ingredient only</span> - never a brand or
                trade name (the form will refuse one) - and never tell farmers to mix products
                together. The warning box above is shown to farmers automatically under every
                Level 4 treatment, in their language.
              </p>
            </div>
          )}
          {controlLevel === 'planning' && (
            <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-900">
              Level 5 is long-term planning: crop insurance (PCIC), resistant or tolerant varieties
              (only from DA, NSIC/BPI, PhilMaize, PhilRice or CAO sources) and rotation crops. For
              rotation, list only crops that are not hosts of this disease.
            </p>
          )}

          {/* ---------- English | Cebuano, side by side ---------- */}
          <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
            <div className="border-b-2 border-leaf-200 pb-1">
              <h3 className="text-sm font-semibold text-gray-900">English</h3>
            </div>
            <div className="border-b-2 border-leaf-200 pb-1">
              <h3 className="text-sm font-semibold text-gray-900">
                Cebuano <span className="font-normal text-gray-400">(Binisaya)</span>
              </h3>
              <p className="text-[11px] text-gray-400">
                Type it yourself - nothing is translated automatically.
              </p>
            </div>

            <BilingualField
              label="Title"
              required
              english={title}
              onEnglish={setTitle}
              cebuano={titleCeb}
              onCebuano={setTitleCeb}
              englishPlaceholder="Fungicide Application"
            />
            <BilingualField
              label="Recommendation text"
              required
              multiline
              rows={4}
              english={text}
              onEnglish={setText}
              cebuano={textCeb}
              onCebuano={setTextCeb}
            />
            <BilingualField
              label="Application method (optional)"
              multiline
              rows={2}
              english={applicationMethod}
              onEnglish={setApplicationMethod}
              cebuano={applicationMethodCeb}
              onCebuano={setApplicationMethodCeb}
            />
            <BilingualField
              label="Preventive measures (optional)"
              multiline
              rows={2}
              english={preventiveMeasures}
              onEnglish={setPreventiveMeasures}
              cebuano={preventiveMeasuresCeb}
              onCebuano={setPreventiveMeasuresCeb}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <div className="flex shrink-0 gap-3 border-t border-gray-100 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-lg border border-gray-200 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={save}
            className="flex-1 rounded-lg bg-leaf-600 py-2.5 text-sm font-medium text-white hover:bg-leaf-700 disabled:opacity-60"
          >
            {isSaving ? 'Saving…' : existing ? 'Save changes' : 'Add recommendation'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * One field in both languages, side by side. When only one side is
 * filled in it shows a warning under the empty side - the admin can
 * still save (the one exception is the English title / text, which the
 * app and the table require, so those are checked on Save).
 */
function BilingualField({
  label,
  english,
  onEnglish,
  cebuano,
  onCebuano,
  multiline = false,
  rows = 2,
  required = false,
  englishPlaceholder,
}: {
  label: string;
  english: string;
  onEnglish: (v: string) => void;
  cebuano: string;
  onCebuano: (v: string) => void;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  englishPlaceholder?: string;
}) {
  const hasEnglish = english.trim() !== '';
  const hasCebuano = cebuano.trim() !== '';

  return (
    <>
      <div>
        <FieldInput
          label={`${label} - English`}
          value={english}
          onChange={onEnglish}
          multiline={multiline}
          rows={rows}
          placeholder={englishPlaceholder}
        />
        {!hasEnglish && hasCebuano && (
          <p className={`mt-1 text-xs ${required ? 'text-red-600' : 'text-amber-700'}`}>
            {required
              ? 'English is required - the English app needs this text.'
              : 'Warning: English is empty - farmers using the app in English will not see this.'}
          </p>
        )}
      </div>
      <div>
        <FieldInput
          label={`${label} - Cebuano`}
          value={cebuano}
          onChange={onCebuano}
          multiline={multiline}
          rows={rows}
        />
        {hasEnglish && !hasCebuano && (
          <p className="mt-1 text-xs text-amber-700">
            Warning: Cebuano is empty - farmers using the app in Cebuano will see the English
            text. You can still save.
          </p>
        )}
      </div>
    </>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  multiline,
  rows,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline: boolean;
  rows: number;
  placeholder?: string;
}) {
  const className =
    'mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-leaf-500 focus:outline-none';
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</span>
      {multiline ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={rows}
          className={`${className} resize-y`}
        />
      ) : (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={className}
        />
      )}
    </label>
  );
}
