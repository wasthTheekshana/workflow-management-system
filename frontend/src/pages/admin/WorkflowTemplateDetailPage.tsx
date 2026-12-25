import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { t } from '../../i18n';
import { getWorkflowTemplate, saveWorkflowStages, WorkflowTemplateDetail } from '../../api/workflowTemplates';
import { listUsers } from '../../api/users';
import { listRoles } from '../../api/roles';
import { listGroups } from '../../api/groups';
import { ApiError } from '../../api/client';
import { FlowCanvas } from '../../components/workflow/FlowCanvas';
import { StageFields } from '../../components/workflow/StageFields';
import { AssigneeType, findProblem, newStage, People, StageDraft, toStageDraft, toStageInput } from '../../components/workflow/stageDraft';
import { useIsWide } from '../../utils/useIsWide';
import { Button, InlineError, LinkButton, PageHeader, Panel, Sheet, Spinner } from '../../components/ui';

function Designer({ workflow, people }: { workflow: WorkflowTemplateDetail; people: People }) {
  const queryClient = useQueryClient();
  const { questions } = workflow;
  const [stages, setStages] = useState<StageDraft[]>(() => workflow.stages.map((stage) => toStageDraft(stage, people)));
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [state, setState] = useState<'saved' | 'changed' | null>(null);
  // Problems are only pointed out once the administrator tries to save.
  const [showProblems, setShowProblems] = useState(false);
  const isWide = useIsWide();
  const editorRef = useRef<HTMLDivElement>(null);

  const problems = new Map<string, string>();
  for (const stage of stages) {
    const problem = findProblem(stage, people, questions);
    if (problem) problems.set(stage.key, problem);
  }
  const selected = stages.find((stage) => stage.key === selectedKey);
  const selectedIndex = selected ? stages.indexOf(selected) : -1;

  function change(next: StageDraft[]) {
    setStages(next);
    setState('changed');
  }

  const saveMutation = useMutation({
    mutationFn: () => saveWorkflowStages(workflow, stages.map((stage) => toStageInput(stage, questions))),
    onSuccess: (saved) => {
      queryClient.setQueryData(['workflowTemplate', workflow.id], saved);
      // The saved stages have ids now; what is open stays open.
      setStages(saved.stages.map((stage) => toStageDraft(stage, people)));
      setSelectedKey(selectedIndex === -1 ? null : saved.stages[selectedIndex].id);
      setShowProblems(false);
      setState('saved');
    },
  });

  useEffect(() => {
    if (state !== 'changed') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state]);

  // Beside the flow, the form of a new stage is ready to type in.
  function open(key: string, focusName = false) {
    setSelectedKey(key);
    if (focusName && isWide) setTimeout(() => editorRef.current?.querySelector('input')?.focus({ preventScroll: true }));
  }

  function add(type: AssigneeType, position: number) {
    const stage = newStage(type);
    change([...stages.slice(0, position), stage, ...stages.slice(position)]);
    open(stage.key, true);
  }

  function move(key: string, position: number) {
    const from = stages.findIndex((stage) => stage.key === key);
    if (position === from || position === from + 1) return;
    const rest = stages.filter((stage) => stage.key !== key);
    rest.splice(position > from ? position - 1 : position, 0, stages[from]);
    change(rest);
  }

  function remove(key: string) {
    change(stages.filter((stage) => stage.key !== key));
    setSelectedKey(null);
  }

  function save() {
    const incomplete = stages.find((stage) => problems.has(stage.key));
    if (incomplete) {
      setShowProblems(true);
      open(incomplete.key);
    } else {
      saveMutation.mutate();
    }
  }

  function discard() {
    setStages(workflow.stages.map((stage) => toStageDraft(stage, people)));
    setSelectedKey(null);
    setShowProblems(false);
    setState(null);
    saveMutation.reset();
  }

  const error = saveMutation.error;
  const editor = selected && (
    <>
      {showProblems && problems.has(selected.key) && (
        <div className="mb-4">
          <InlineError>{problems.get(selected.key)}</InlineError>
        </div>
      )}
      <StageFields
        key={selected.key}
        stage={selected}
        people={people}
        questions={questions}
        onChange={(patch) => change(stages.map((stage) => (stage.key === selected.key ? { ...stage, ...patch } : stage)))}
      />
      <div className="flex flex-wrap gap-2 border-t border-rule pt-4">
        <Button type="button" variant="secondary" disabled={selectedIndex === 0} onClick={() => move(selected.key, selectedIndex - 1)}>
          {t('Move up')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={selectedIndex === stages.length - 1}
          onClick={() => move(selected.key, selectedIndex + 2)}
        >
          {t('Move down')}
        </Button>
        <Button type="button" variant="danger-ghost" onClick={() => remove(selected.key)}>
          {t('Remove stage')}
        </Button>
      </div>
    </>
  );
  const editorTitle = selected ? t('Stage {number}', { number: selectedIndex + 1 }) : t('Stage');

  return (
    <>
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <Panel padded={false} className="min-w-0 overflow-hidden">
          <FlowCanvas
            stages={stages}
            people={people}
            questions={questions}
            problems={showProblems ? problems : new Map()}
            selectedKey={selectedKey}
            onSelect={open}
            onAdd={add}
            onMove={move}
          />
        </Panel>
        {isWide && (
          <div ref={editorRef} className="sticky top-[4.5rem] max-h-[calc(100vh-10rem)] min-w-0 overflow-y-auto">
            <Panel title={editorTitle}>
              {editor || (
                <p className="text-muted">
                  {stages.length === 0 ? t('Add the first stage to say who approves.') : t('Choose a stage to change it.')}
                </p>
              )}
            </Panel>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-5 border-t border-rule bg-surface px-4 py-3 pb-safe lg:mx-0 lg:rounded-panel lg:border">
        {error && (
          <div className="mb-3">
            <InlineError>{error instanceof ApiError ? error.message : t('The workflow could not be saved. Try again.')}</InlineError>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button type="button" loading={saveMutation.isPending} disabled={stages.length === 0 || state !== 'changed'} onClick={save}>
            {t('Save workflow')}
          </Button>
          {state === 'changed' && (
            <Button type="button" variant="ghost" disabled={saveMutation.isPending} onClick={discard}>
              {t('Undo changes')}
            </Button>
          )}
          <p role="status" className={`min-w-0 ${state === 'saved' ? 'text-status-approved' : 'text-muted'}`}>
            {state === 'saved' ? t('Workflow saved') : state === 'changed' ? t('Not saved yet') : ''}
          </p>
        </div>
      </div>

      {!isWide && (
        <Sheet
          open={Boolean(selected)}
          title={editorTitle}
          onClose={() => setSelectedKey(null)}
          footer={
            <Button type="button" onClick={() => setSelectedKey(null)}>
              {t('Done')}
            </Button>
          }
        >
          {editor}
        </Sheet>
      )}
    </>
  );
}

export function WorkflowTemplateDetailPage() {
  const { id } = useParams<{ id: string }>();
  // Fresh each time: saving is refused when it is based on an old version.
  const { data: workflow, isLoading: isWorkflowLoading, isFetchedAfterMount } = useQuery({
    queryKey: ['workflowTemplate', id],
    queryFn: () => getWorkflowTemplate(id!),
    enabled: Boolean(id),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const users = useQuery({ queryKey: ['users'], queryFn: listUsers });
  const roles = useQuery({ queryKey: ['roles'], queryFn: listRoles });
  const groups = useQuery({ queryKey: ['groups'], queryFn: listGroups });

  if (isWorkflowLoading || users.isLoading || roles.isLoading || groups.isLoading) return <Spinner />;
  if (!workflow || !users.data || !roles.data || !groups.data) {
    return <InlineError>{t('The workflow could not be loaded. Refresh to try again.')}</InlineError>;
  }
  if (!isFetchedAfterMount) return <Spinner />;

  return (
    <div className="min-w-0">
      <PageHeader
        title={workflow.name}
        description={t('Changes apply to requests sent from now on. Requests already running keep the stages they started with.')}
        actions={
          <LinkButton to="/admin/workflow-templates" variant="ghost">
            {t('Back to list')}
          </LinkButton>
        }
      />
      <Designer key={workflow.id} workflow={workflow} people={{ users: users.data, roles: roles.data, groups: groups.data }} />
    </div>
  );
}
