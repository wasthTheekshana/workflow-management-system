import { KeyboardEvent, PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { useWorkingHours } from '../../api/workingHours';
import { describeConditions, readConditions, RouteQuestion, toField } from '../../utils/stageConditions';
import { formatLimit } from '../../utils/workingHours';
import { Badge } from '../ui';
import { AssigneeType, assigneeName, People, StageDraft } from './stageDraft';
import { useFlowDrag } from './useFlowDrag';

interface FlowCanvasProps {
  stages: StageDraft[];
  people: People;
  questions: RouteQuestion[];
  // What is still missing in a stage, by its key.
  problems: Map<string, string>;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onAdd: (type: AssigneeType, position: number) => void;
  // `position` counts in the list before the move.
  onMove: (key: string, position: number) => void;
}

type DragItem = { stage: StageDraft } | { type: AssigneeType };

const ICONS: Record<AssigneeType, string> = {
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 8c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5',
  role: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  group: 'M9 11.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zm-6 7.5c0-2.8 2.7-4.7 6-4.7s6 1.9 6 4.7M16 4.8a3.5 3.5 0 010 6.4M17.5 14.6c2.1.6 3.5 2.2 3.5 4.4',
};

function AssigneeIcon({ type }: { type: AssigneeType }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[type]} />
    </svg>
  );
}

const blockName = (type: AssigneeType) => ({ user: t('Person'), role: t('Role'), group: t('Group') })[type];

function Terminal({ label, tone }: { label: string; tone: 'start' | 'end' }) {
  return (
    <p
      className={`mx-auto w-fit max-w-full rounded-full px-4 py-2 text-center font-medium ${
        tone === 'start' ? 'bg-ink text-white' : 'bg-status-approved-bg text-status-approved'
      }`}
    >
      {label}
    </p>
  );
}

// The line between two stages, with a button to add one there.
function Slot({ isTarget, isDragging, label, onAdd }: { isTarget: boolean; isDragging: boolean; label: string; onAdd: () => void }) {
  if (isDragging) {
    return (
      <div aria-hidden className={`mx-auto my-1 flex h-12 w-full items-center justify-center rounded-control border-2 border-dashed ${isTarget ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-transparent'}`}>
        {isTarget ? t('Drop here') : <span className="h-full w-px bg-muted/50" />}
      </div>
    );
  }
  return (
    <div className="relative mx-auto flex h-14 w-11 items-center justify-center">
      <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-muted/50" />
      <button
        type="button"
        aria-label={label}
        onClick={onAdd}
        className="group relative flex h-11 w-11 items-center justify-center rounded-full"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-muted/60 bg-surface text-base leading-none text-muted group-hover:border-accent group-hover:bg-accent group-hover:text-white">
          +
        </span>
      </button>
    </div>
  );
}

function StageSummary({ stage, position, people, questions, problem }: { stage: StageDraft; position: number; people: People; questions: RouteQuestion[]; problem?: string }) {
  const { data: workingHours } = useWorkingHours();
  const { conditions, isComplete } = readConditions(stage.conditions, questions);
  return (
    <span className="block min-w-0 text-left">
      {stage.conditions && (
        <span className="mb-2 block break-words rounded-control bg-status-due-bg px-2.5 py-1.5 text-status-due">
          {conditions && isComplete
            ? t('Only when {condition}', { condition: describeConditions(conditions, questions.map(toField)) })
            : t('Only for some answers')}
        </span>
      )}
      <span className="block break-words font-medium text-ink">
        {position}. {stage.name.trim() || t('New stage')}
      </span>
      <span className="mt-1 flex min-w-0 items-start gap-1.5">
        <AssigneeIcon type={stage.assigneeType} />
        <span className="min-w-0 break-words">{assigneeName(stage, people) ?? blockName(stage.assigneeType)}</span>
      </span>
      <span className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
        {stage.consensusType === 'all' && <Badge tone="consensus">{t('Everyone must approve')}</Badge>}
        {stage.consensusType === 'any' && <Badge tone="consensus">{t('First approval is enough')}</Badge>}
        {stage.requireSignature && <Badge tone="approved">{t('Must sign')}</Badge>}
        {stage.slaHours && <Badge tone="progress">{t('Time limit: {limit}', { limit: formatLimit(Number(stage.slaHours), workingHours) })}</Badge>}
      </span>
      {problem && <span className="mt-2 block break-words text-status-overdue">{problem}</span>}
    </span>
  );
}

export function FlowCanvas({ stages, people, questions, problems, selectedKey, onSelect, onAdd, onMove }: FlowCanvasProps) {
  const flowRef = useRef<HTMLDivElement>(null);
  const [announcement, setAnnouncement] = useState('');
  // A stage moved with the keyboard keeps the focus on its handle.
  const focusHandleOf = useRef<string | null>(null);
  useEffect(() => {
    if (focusHandleOf.current) {
      flowRef.current?.querySelector<HTMLElement>(`[data-handle="${focusHandleOf.current}"]`)?.focus();
      focusHandleOf.current = null;
    }
  }, [stages]);

  const { drag, begin, isClick } = useFlowDrag<DragItem>(flowRef, (item, slot) =>
    'type' in item ? onAdd(item.type, slot) : onMove(item.stage.key, slot),
  );
  const draggedKey = drag && 'stage' in drag.item ? drag.item.stage.key : null;

  function moveWithKeys(event: KeyboardEvent, stage: StageDraft, index: number) {
    const to = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : -1;
    if (to < 0 || to >= stages.length) return;
    event.preventDefault();
    focusHandleOf.current = stage.key;
    onMove(stage.key, to > index ? to + 1 : to);
    setAnnouncement(t('{name} is now stage {number} of {count}', { name: stage.name || t('New stage'), number: to + 1, count: stages.length }));
  }

  // With a mouse the whole card can be dragged; a finger on it scrolls.
  const beginFromCard = (event: ReactPointerEvent<HTMLElement>, stage: StageDraft) =>
    event.pointerType === 'mouse' && begin(event, { stage });

  const slot = (position: number) => (
    <Slot
      isDragging={Boolean(drag)}
      isTarget={drag?.slot === position}
      label={
        position === stages.length
          ? t('Add a stage at the end')
          : t('Add a stage before {name}', { name: stages[position].name || t('New stage') })
      }
      onAdd={() => onAdd('user', position)}
    />
  );

  return (
    <div className={drag ? 'select-none' : ''}>
      <div className="border-b border-rule px-4 py-3">
        <p className="mb-2 text-muted">{t('Drag a block into the flow, or press it to add it at the end.')}</p>
        <div className="grid grid-cols-3 gap-2 sm:flex">
          {(['user', 'role', 'group'] as const).map((type) => (
            <button
              key={type}
              type="button"
              onPointerDown={(event) => begin(event, { type })}
              onClick={() => isClick() && onAdd(type, stages.length)}
              className="flex min-h-11 min-w-0 cursor-grab touch-none select-none flex-col items-center justify-center gap-1 rounded-control border border-rule bg-surface px-1 py-1.5 font-medium text-ink hover:border-accent hover:text-accent sm:flex-row sm:gap-1.5 sm:px-4"
            >
              <AssigneeIcon type={type} />
              <span className="min-w-0 break-words">{blockName(type)}</span>
            </button>
          ))}
        </div>
      </div>

      <div
        ref={flowRef}
        className="bg-canvas bg-[radial-gradient(#d5dce5_1px,transparent_1px)] px-4 py-6 [background-size:18px_18px] sm:px-8"
      >
        <div className="mx-auto max-w-md">
          <Terminal tone="start" label={t('Someone sends a request')} />
          {stages.map((stage, index) => (
            <div key={stage.key}>
              {slot(index)}
              <div
                data-stage
                onPointerDown={(event) => beginFromCard(event, stage)}
                className={`flex rounded-panel border bg-surface ${
                  problems.has(stage.key) ? 'border-status-overdue' : selectedKey === stage.key ? 'border-accent' : 'border-rule'
                } ${selectedKey === stage.key ? 'ring-2 ring-accent/30' : ''} ${draggedKey === stage.key ? 'opacity-40' : ''}`}
              >
                <button
                  type="button"
                  data-handle={stage.key}
                  aria-label={t('Move {name}. Drag it, or use the up and down arrow keys.', { name: stage.name || t('New stage') })}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    begin(event, { stage });
                  }}
                  onKeyDown={(event) => moveWithKeys(event, stage, index)}
                  className="flex min-h-11 w-11 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-l-panel text-muted hover:bg-canvas focus-visible:ring-inset focus-visible:ring-offset-0"
                >
                  <svg viewBox="0 0 12 20" className="h-5 w-3" fill="currentColor" aria-hidden>
                    {[4, 10, 16].flatMap((y) => [3, 9].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.4" />))}
                  </svg>
                </button>
                <button
                  type="button"
                  aria-current={selectedKey === stage.key || undefined}
                  onClick={() => isClick() && onSelect(stage.key)}
                  className="min-w-0 flex-1 rounded-r-panel py-3 pr-4"
                >
                  <StageSummary stage={stage} position={index + 1} people={people} questions={questions} problem={problems.get(stage.key)} />
                </button>
              </div>
            </div>
          ))}
          {slot(stages.length)}
          <Terminal tone="end" label={t('Approved')} />
        </div>
      </div>

      {drag && (
        <div
          aria-hidden
          className="pointer-events-none fixed left-0 top-0 z-50 max-w-[16rem] rounded-panel border border-accent bg-surface px-3 py-2 font-medium text-ink shadow-lg"
          style={{ transform: `translate(${drag.x + 12}px, ${drag.y + 12}px)` }}
        >
          <span className="line-clamp-2 break-words">
            {'type' in drag.item ? blockName(drag.item.type) : drag.item.stage.name || t('New stage')}
          </span>
        </div>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
