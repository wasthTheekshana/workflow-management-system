import React, { useState, useEffect, useId, useRef } from 'react';
import { useFocusTrap } from './ui/useFocusTrap';
import {
  getInstanceVersions,
  getInstanceDiff,
  InstanceVersionInfo,
  DocumentDiffResult,
} from '../api/diff';
import { t } from '../i18n';

interface DocumentDiffViewerProps {
  instanceId: string;
  isOpen: boolean;
  onClose: () => void;
}

export const DocumentDiffViewer: React.FC<DocumentDiffViewerProps> = ({
  instanceId,
  isOpen,
  onClose,
}) => {
  const [versions, setVersions] = useState<InstanceVersionInfo[]>([]);
  const [fromVer, setFromVer] = useState<number>(0);
  const [toVer, setToVer] = useState<number>(1);
  const [diffResult, setDiffResult] = useState<DocumentDiffResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'inline' | 'split'>('inline');

  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(isOpen, dialogRef, onClose);

  useEffect(() => {
    if (!isOpen) return;

    let mounted = true;
    async function loadVersions() {
      setLoading(true);
      setError(null);
      try {
        const list = await getInstanceVersions(instanceId);
        if (!mounted) return;
        setVersions(list);

        if (list.length > 0) {
          const max = list[list.length - 1].version_number;
          const prev = list.length > 1 ? list[list.length - 2].version_number : 0;
          setFromVer(prev);
          setToVer(max);
        }
      } catch (err: unknown) {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : t('Failed to load version history'));
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadVersions();
    return () => {
      mounted = false;
    };
  }, [instanceId, isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    let mounted = true;
    async function fetchDiff() {
      setLoading(true);
      setError(null);
      try {
        const res = await getInstanceDiff(instanceId, fromVer, toVer);
        if (mounted) setDiffResult(res);
      } catch (err: unknown) {
        if (mounted) setError(err instanceof Error ? err.message : t('Failed to compute diff'));
      } finally {
        if (mounted) setLoading(false);
      }
    }

    fetchDiff();
    return () => {
      mounted = false;
    };
  }, [instanceId, isOpen, fromVer, toVer]);

  if (!isOpen) return null;

  const selectClass =
    'min-h-11 rounded-control border border-rule bg-surface px-2.5 py-1.5 text-base font-medium text-ink sm:min-h-9 sm:text-xs';
  const labelClass = 'text-xs font-semibold uppercase tracking-wider text-muted';
  const modeClass = (active: boolean) =>
    `min-h-11 rounded-control px-3 text-xs font-medium transition-colors sm:min-h-8 ${
      active ? 'bg-surface font-semibold text-accent shadow-sm' : 'text-body hover:text-ink'
    }`;

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-ink/50" onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex h-full w-full flex-col overflow-hidden bg-surface sm:h-auto sm:max-h-[90dvh] sm:max-w-5xl sm:rounded-panel"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-rule bg-canvas px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-control border border-rule bg-accent-soft font-bold text-accent sm:flex">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold text-ink sm:text-lg">{t('Document Redline & Revision Diff')}</h2>
              <p className="hidden text-xs text-muted sm:block">
                {t('Compare text changes, edits, and word additions/deletions across approval stages')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close')}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-control text-muted transition-colors hover:bg-surface hover:text-ink sm:min-h-9 sm:min-w-9"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Toolbar & Version Selector */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-rule bg-surface px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <div className="flex items-center gap-2">
              <label htmlFor={`${titleId}-from`} className={labelClass}>{t('Base:')}</label>
              <select
                id={`${titleId}-from`}
                value={fromVer}
                onChange={(e) => setFromVer(Number(e.target.value))}
                className={selectClass}
              >
                <option value={0}>{t('v0 (Initial Template)')}</option>
                {versions.map((v) => (
                  <option key={`from-${v.version_number}`} value={v.version_number}>
                    v{v.version_number} {v.uploader_email ? `(${v.uploader_email})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <span className="font-bold text-muted" aria-hidden="true">→</span>

            <div className="flex items-center gap-2">
              <label htmlFor={`${titleId}-to`} className={labelClass}>{t('Compare with:')}</label>
              <select
                id={`${titleId}-to`}
                value={toVer}
                onChange={(e) => setToVer(Number(e.target.value))}
                className={selectClass}
              >
                {versions.map((v) => (
                  <option key={`to-${v.version_number}`} value={v.version_number}>
                    v{v.version_number} {v.uploader_email ? `(${v.uploader_email})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Stat Badges */}
            {diffResult?.stats && (
              <div className="ml-2 flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-status-approved-bg px-2.5 py-0.5 text-xs font-semibold text-status-approved">
                  <span className="font-bold">+</span>
                  {t('{count} added', { count: diffResult.stats.additions })}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-status-overdue-bg px-2.5 py-0.5 text-xs font-semibold text-status-overdue">
                  <span className="font-bold">−</span>
                  {t('{count} removed', { count: diffResult.stats.deletions })}
                </span>
              </div>
            )}
          </div>

          {/* View Mode Switcher */}
          <div className="flex items-center rounded-control border border-rule bg-canvas p-1">
            <button
              type="button"
              aria-pressed={viewMode === 'inline'}
              onClick={() => setViewMode('inline')}
              className={modeClass(viewMode === 'inline')}
            >
              {t('Inline Redline')}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'split'}
              onClick={() => setViewMode('split')}
              className={modeClass(viewMode === 'split')}
            >
              {t('Side-by-Side (Split)')}
            </button>
          </div>
        </div>

        {/* Diff Content Body */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-canvas p-4 sm:p-6">
          {loading && (
            <div role="status" className="flex items-center justify-center gap-3 py-20 text-muted">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent"></div>
              <span className="text-sm font-medium">{t('Computing revision diff...')}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-control border border-status-overdue bg-status-overdue-bg p-4 text-sm text-status-overdue">
              <p className="font-semibold">{t('Unable to compare versions')}</p>
              <p className="mt-1 text-xs">{error}</p>
            </div>
          )}

          {!loading && !error && diffResult && (
            <div>
              {/* Identical check */}
              {diffResult.stats.changes === 0 ? (
                <div className="rounded-panel border border-rule bg-surface p-8 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-canvas text-muted">
                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <h3 className="text-sm font-semibold text-ink">{t('No Differences Detected')}</h3>
                  <p className="mt-1 text-xs text-muted">
                    {t('Version {from} and Version {to} have identical text content. Changes to formatting or images are not compared.', {
                      from: diffResult.fromVersion,
                      to: diffResult.toVersion,
                    })}
                  </p>
                </div>
              ) : viewMode === 'inline' ? (
                /* Inline Word-level Redline View */
                <div className="overflow-x-auto whitespace-pre-wrap rounded-panel border border-rule bg-surface p-4 font-mono text-sm leading-relaxed sm:p-6">
                  {diffResult.wordDiff.map((chunk, idx) => {
                    if (chunk.type === 'added') {
                      return (
                        <ins
                          key={idx}
                          className="rounded border-b-2 border-status-approved bg-status-approved-bg px-1 py-0.5 font-semibold text-status-approved no-underline"
                          title={t('Added in v{number}', { number: diffResult.toVersion })}
                        >
                          {chunk.text}
                        </ins>
                      );
                    }
                    if (chunk.type === 'removed') {
                      return (
                        <del
                          key={idx}
                          className="rounded border-b-2 border-status-overdue bg-status-overdue-bg px-1 py-0.5 text-status-overdue line-through"
                          title={t('Removed from v{number}', { number: diffResult.fromVersion })}
                        >
                          {chunk.text}
                        </del>
                      );
                    }
                    return <span key={idx} className="text-ink">{chunk.text}</span>;
                  })}
                </div>
              ) : (
                /* Side-by-Side (Split) Line Diff View */
                <div className="overflow-x-auto">
                  <div className="grid min-w-[40rem] grid-cols-2 gap-4">
                    {/* Left Column: Version From */}
                    <div className="flex flex-col overflow-hidden rounded-panel border border-rule bg-surface">
                      <div className="flex items-center justify-between border-b border-rule bg-canvas px-4 py-2 text-xs font-semibold text-ink">
                        <span>{t('Base: v{number}', { number: diffResult.fromVersion })}</span>
                        <span className="font-normal text-muted">{diffResult.fromAuthor}</span>
                      </div>
                      <div className="space-y-1 overflow-x-auto p-4 font-mono text-xs">
                        {diffResult.lineDiff.map((item, idx) => {
                          if (item.type === 'added') {
                            return (
                              <div key={idx} className="select-none italic text-muted">
                                &nbsp;
                              </div>
                            );
                          }
                          if (item.type === 'removed') {
                            return (
                              <div key={idx} className="flex gap-3 rounded border border-status-overdue bg-status-overdue-bg px-2 py-0.5 text-status-overdue">
                                <span className="w-6 select-none text-right">{item.lineNumA}</span>
                                <span className="line-through">{item.line || ' '}</span>
                              </div>
                            );
                          }
                          return (
                            <div key={idx} className="flex gap-3 px-2 py-0.5 text-ink">
                              <span className="w-6 select-none text-right text-muted">{item.lineNumA}</span>
                              <span>{item.line || ' '}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Right Column: Version To */}
                    <div className="flex flex-col overflow-hidden rounded-panel border border-rule bg-surface">
                      <div className="flex items-center justify-between border-b border-rule bg-canvas px-4 py-2 text-xs font-semibold text-ink">
                        <span>{t('Compared: v{number}', { number: diffResult.toVersion })}</span>
                        <span className="font-normal text-muted">{diffResult.toAuthor}</span>
                      </div>
                      <div className="space-y-1 overflow-x-auto p-4 font-mono text-xs">
                        {diffResult.lineDiff.map((item, idx) => {
                          if (item.type === 'removed') {
                            return (
                              <div key={idx} className="select-none italic text-muted">
                                &nbsp;
                              </div>
                            );
                          }
                          if (item.type === 'added') {
                            return (
                              <div key={idx} className="flex gap-3 rounded border border-status-approved bg-status-approved-bg px-2 py-0.5 text-status-approved">
                                <span className="w-6 select-none text-right">{item.lineNumB}</span>
                                <span className="font-semibold">{item.line || ' '}</span>
                              </div>
                            );
                          }
                          return (
                            <div key={idx} className="flex gap-3 px-2 py-0.5 text-ink">
                              <span className="w-6 select-none text-right text-muted">{item.lineNumB}</span>
                              <span>{item.line || ' '}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-rule bg-canvas px-4 py-3 pb-safe text-xs text-muted sm:px-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-status-approved"></span>
              {t('Additions (Green)')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-status-overdue"></span>
              {t('Deletions (Red Strikethrough)')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 shrink-0 rounded-control border border-rule bg-surface px-4 font-medium text-ink transition-colors hover:bg-canvas sm:min-h-9"
          >
            {t('Close')}
          </button>
        </div>
      </div>
    </div>
  );
};
