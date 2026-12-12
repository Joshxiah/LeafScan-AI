/**
 * Diseases page for the CAO admin platform.
 *
 * Route: /diseases  (deep-linkable per class: /diseases#gray_leaf_spot)
 *
 * The reference content behind every detection: the four classes the
 * model can output. The four classes themselves are fixed, but the
 * CAO can edit each one's name, description, symptoms and default
 * risk level here (they are stored as data for exactly that reason).
 * Treatment recommendations are managed on the Recommendations page.
 *
 * Tapping "Diseases" shows the classes first, as a compact grid;
 * picking one then shows only that disease's full detail, mirroring
 * the same select-then-drill-in flow as the Recommendations page.
 *
 * The English / Cebuano toggle (saved, shared with the Recommendations
 * page) shows the same text the mobile app shows in Cebuano. It is a
 * read-only view: a field with no Cebuano saved shows the English text
 * greyed out with a "No Cebuano translation yet" badge. Editing stays
 * in English; the disease name and scientific name are never translated.
 */

import { useEffect, useState } from 'react';

import { AdminLayout } from '../components/layout/AdminLayout';
import { ApiError } from '../services/api';
import * as diseaseService from '../services/disease.service';
import { ControlLevelBadge } from '../components/ControlLevelBadge';
import { FormattedText } from '../components/FormattedText';
import { LanguageToggle } from '../components/LanguageToggle';
import { PpeWarning } from '../components/PpeWarning';
import { SciName } from '../components/SciName';
import { useContentLanguage, type ContentLang } from '../hooks/useContentLanguage';
import { localizedText, type LocalizedText } from '../utils/localizedText';
import { RISK_NAME, type DiseaseInfo, type RiskLevel } from '../types';

const RISK_LEVELS: RiskLevel[] = ['none', 'low', 'moderate', 'high'];

export function DiseasesPage() {
  const [diseases, setDiseases] = useState<DiseaseInfo[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [lang] = useContentLanguage();
  /** The same list as the app gets in Cebuano; loaded when the toggle is on Cebuano. */
  const [cebDiseases, setCebDiseases] = useState<DiseaseInfo[] | null>(null);

  useEffect(() => {
    let isMounted = true;
    diseaseService
      .listDiseases()
      .then((data) => {
        if (!isMounted) return;
        setDiseases(data);
        const hash = window.location.hash.slice(1);
        const linked = hash ? data.find((d) => d.classLabel === hash) : undefined;
        if (linked) setSelectedId(linked.id);
      })
      .catch((error) => {
        if (isMounted) {
          setErrorMessage(
            error instanceof ApiError ? error.message : 'Could not load the disease library.'
          );
        }
      });
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (lang !== 'ceb') return;
    let isMounted = true;
    diseaseService
      .listDiseases('ceb')
      .then((data) => {
        if (isMounted) setCebDiseases(data);
      })
      .catch(() => {
        if (isMounted) setCebDiseases(null);
      });
    return () => {
      isMounted = false;
    };
  }, [lang]);

  const selectedDisease = diseases?.find((d) => d.id === selectedId) ?? null;
  const selectedCeb = cebDiseases?.find((d) => d.id === selectedId) ?? null;

  function applyUpdate(updated: DiseaseInfo) {
    setDiseases((list) =>
      list ? list.map((d) => (d.id === updated.id ? updated : d)) : list
    );
    setCebDiseases(null);
    setIsEditing(false);
  }

  return (
    <AdminLayout title="Diseases">
      <div className="flex items-center justify-between">
        {selectedDisease ? (
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setIsEditing(false);
            }}
            className="text-sm font-medium text-leaf-700 hover:underline"
          >
            ← Back to diseases
          </button>
        ) : (
          <p className="text-sm text-gray-500">Select a disease to view its details.</p>
        )}
        <LanguageToggle />
      </div>

      {errorMessage && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
          <p className="text-sm text-red-700">{errorMessage}</p>
        </div>
      )}

      {!diseases ? (
        <div className="mt-4 flex h-64 items-center justify-center">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-leaf-200 border-t-leaf-600" />
        </div>
      ) : !selectedDisease ? (
        <DiseaseSelector diseases={diseases} onSelect={setSelectedId} />
      ) : (
        <div className="mt-4">
          {isEditing ? (
            <DiseaseEditCard
              disease={selectedDisease}
              onCancel={() => setIsEditing(false)}
              onSaved={applyUpdate}
            />
          ) : (
            <DiseaseCard
              disease={selectedDisease}
              cebuano={selectedCeb}
              lang={lang}
              onEdit={() => setIsEditing(true)}
            />
          )}
        </div>
      )}
    </AdminLayout>
  );
}

function DiseaseSelector({
  diseases,
  onSelect,
}: {
  diseases: DiseaseInfo[];
  onSelect: (id: number) => void;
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
      {diseases.map((disease) => (
        <button
          key={disease.id}
          type="button"
          onClick={() => onSelect(disease.id)}
          className="rounded-xl border border-gray-200 bg-white p-5 text-left transition-colors hover:border-leaf-300 hover:bg-leaf-50"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-gray-900">{disease.displayName}</h3>
          </div>
          {disease.scientificName && (
            <p className="mt-0.5 text-xs text-gray-500">
              (<SciName value={disease.scientificName} />)
            </p>
          )}
          <p className="mt-3 text-xs font-medium text-leaf-700">
            {disease.treatments.length} treatment{disease.treatments.length === 1 ? '' : 's'} →
          </p>
        </button>
      ))}
    </div>
  );
}

/** Small amber tag for text that has no Cebuano saved yet (the English is shown instead). */
function MissingCebuano() {
  return (
    <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-medium not-italic text-amber-800">
      No Cebuano translation yet
    </span>
  );
}

/**
 * The server answers lang=ceb with English wherever no Cebuano is saved,
 * so a Cebuano value identical to the English one means "not translated".
 */
const cebuanoOf = (english: string | null, fromServer: string | null | undefined) =>
  fromServer && fromServer !== english ? fromServer : null;

function DiseaseCard({
  disease,
  cebuano,
  lang,
  onEdit,
}: {
  disease: DiseaseInfo;
  cebuano: DiseaseInfo | null;
  lang: ContentLang;
  onEdit: () => void;
}) {
  // Until the Cebuano list has arrived, keep showing English.
  const showing: ContentLang = lang === 'ceb' && cebuano ? 'ceb' : 'en';
  const description = localizedText(
    disease.description,
    cebuanoOf(disease.description, cebuano?.description),
    showing
  );
  const symptoms = localizedText(
    disease.symptoms,
    cebuanoOf(disease.symptoms, cebuano?.symptoms),
    showing
  );
  const dim = (field: LocalizedText) => (field.fallback ? 'italic text-gray-400' : '');

  return (
    <section
      id={disease.classLabel}
      className="scroll-mt-6 rounded-xl border border-gray-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold text-gray-900">{disease.displayName}</h2>
        {disease.isHealthy && (
          <span className="rounded bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
            Healthy class
          </span>
        )}
        {lang === 'en' ? (
          <button
            type="button"
            onClick={onEdit}
            className="ml-auto rounded-lg border border-gray-200 px-3 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100"
          >
            Edit
          </button>
        ) : (
          <span className="ml-auto text-xs text-gray-400">
            {cebuano
              ? 'Cebuano view - read only. Switch to English to edit.'
              : 'Loading Cebuano text…'}
          </span>
        )}
      </div>

      {disease.scientificName && (
        <p className="mt-0.5 text-sm text-gray-500">
          (<SciName value={disease.scientificName} />)
        </p>
      )}
      {description.text && (
        <p className={`mt-3 whitespace-pre-line text-sm text-gray-700 ${dim(description)}`}>
          <FormattedText value={description.text} shownAbove={disease.scientificName} />
          {description.fallback && <MissingCebuano />}
        </p>
      )}
      {symptoms.text && (
        <div className="mt-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400">Symptoms</h3>
          <p className={`mt-1 whitespace-pre-line text-sm text-gray-700 ${dim(symptoms)}`}>
            <FormattedText value={symptoms.text} shownAbove={disease.scientificName} />
            {symptoms.fallback && <MissingCebuano />}
          </p>
        </div>
      )}

      <div className="mt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400">
          Treatment recommendations ({disease.treatments.length})
        </h3>
        {disease.treatments.length === 0 ? (
          <p className="mt-1 text-sm text-gray-400">None published for this class yet.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {disease.treatments.map((treatment) => {
              const ceb = cebuano?.treatments.find((t) => t.id === treatment.id);
              const title = localizedText(
                treatment.title,
                cebuanoOf(treatment.title, ceb?.title),
                showing
              );
              const text = localizedText(
                treatment.recommendationText,
                cebuanoOf(treatment.recommendationText, ceb?.recommendationText),
                showing
              );
              return (
                <li key={treatment.id} className="text-sm text-gray-700">
                  <span className={`font-medium text-gray-900 ${dim(title)}`}>
                    <FormattedText value={title.text} shownAbove={disease.scientificName} />
                  </span>{' '}
                  <ControlLevelBadge level={treatment.controlLevel} lang={showing} /> —{' '}
                  <span className={dim(text)}>
                    <FormattedText value={text.text} shownAbove={disease.scientificName} />
                  </span>
                  {(title.fallback || text.fallback) && <MissingCebuano />}
                  {treatment.controlLevel === 'chemical' && <PpeWarning lang={showing} />}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2 text-xs text-gray-400">
          Add or edit these on the Recommendations page.
        </p>
      </div>
    </section>
  );
}

function DiseaseEditCard({
  disease,
  onCancel,
  onSaved,
}: {
  disease: DiseaseInfo;
  onCancel: () => void;
  onSaved: (updated: DiseaseInfo) => void;
}) {
  const [displayName, setDisplayName] = useState(disease.displayName);
  const [scientificName, setScientificName] = useState(disease.scientificName ?? '');
  const [description, setDescription] = useState(disease.description ?? '');
  const [symptoms, setSymptoms] = useState(disease.symptoms ?? '');
  const [riskLevel, setRiskLevel] = useState<RiskLevel>(disease.defaultRiskLevel);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    if (displayName.trim().length < 2) {
      setError('The disease name is required.');
      return;
    }
    setIsSaving(true);
    try {
      const { disease: updated } = await diseaseService.updateDisease(disease.id, {
        displayName: displayName.trim(),
        scientificName: scientificName.trim(),
        description: description.trim(),
        symptoms: symptoms.trim(),
        defaultRiskLevel: riskLevel,
      });
      onSaved(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save this disease.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section
      id={disease.classLabel}
      className="scroll-mt-6 rounded-xl border-2 border-leaf-300 bg-white p-5"
    >
      <div className="space-y-3">
        <EditField label="Display name" value={displayName} onChange={setDisplayName} />
        <EditField
          label="Scientific name"
          value={scientificName}
          onChange={setScientificName}
          placeholder="*Puccinia polysora*"
          hint="Put asterisks around the italic part, e.g. *Cercospora zeae-maydis*. Keep rank words (pv., f. sp., spp., var.) outside the asterisks."
        />
        <EditArea
          label="Description"
          value={description}
          onChange={setDescription}
          hint="Names the app knows (e.g. Puccinia polysora) are italicised automatically. Wrap any other scientific name in *asterisks*."
        />
        <EditArea label="Symptoms" value={symptoms} onChange={setSymptoms} />
        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">
            Default risk level
          </span>
          <select
            value={riskLevel}
            onChange={(e) => setRiskLevel(e.target.value as RiskLevel)}
            className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm capitalize focus:border-leaf-500 focus:outline-none"
          >
            {RISK_LEVELS.map((level) => (
              <option key={level} value={level}>
                {RISK_NAME[level]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={isSaving}
          onClick={save}
          className="rounded-lg bg-leaf-600 px-3 py-2 text-sm font-medium text-white hover:bg-leaf-700 disabled:opacity-40"
        >
          {isSaving ? 'Saving…' : 'Save changes'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
        >
          Cancel
        </button>
      </div>
    </section>
  );
}

function EditField({
  label,
  value,
  onChange,
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-leaf-500 focus:outline-none"
      />
      {hint && <span className="mt-1 block text-xs text-gray-400">{hint}</span>}
    </label>
  );
}

function EditArea({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        className="mt-1 w-full resize-y rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-leaf-500 focus:outline-none"
      />
      {hint && <span className="mt-1 block text-xs text-gray-400">{hint}</span>}
    </label>
  );
}
