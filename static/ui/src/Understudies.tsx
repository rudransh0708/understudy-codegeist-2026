// PICK and DRAFT for one ranked item: suggested understudies with reasons (never scores, principle
// 1), "Ask to be backup", the learn-by-doing plan, a cited brief, and the one confirmed write.
import Button from '@atlaskit/button/new';
import Heading from '@atlaskit/heading';
import Lozenge from '@atlaskit/lozenge';
import Tooltip from '@atlaskit/tooltip';
import Modal, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
} from '@atlaskit/modal-dialog';
import { Box, Inline, Stack, Text, xcss } from '@atlaskit/primitives';
import SectionMessage from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import { makeInvoke, router } from '@forge/bridge';
import { SAMPLE_BRIEF_MODEL } from '../../../src/app/sample-brief-model';
import { ErrorNote } from './ErrorNote';
import { AskSomeoneElse } from './AskSomeoneElse';
import { JiraStatus } from './JiraStatus';
import { useCallback, useEffect, useState } from 'react';
import type { Defs, PickView, PlanResult, StoredBrief } from '../../../src/app/contract';
import type { Candidate } from '../../../src/engine/pick';
import { splitCitations } from '../../../src/llm/cite';

const invoke = makeInvoke<Defs>();
const BRIEF_ID = 'understudy-brief';

/** What the sample can't do, said the same way everywhere (Part C). */
export const WRITES_OFF = 'Scan your own team to ask people and create Jira tasks.';

const card = xcss({
  padding: 'space.200',
  borderRadius: 'radius.medium',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
});
const noWrap = xcss({ whiteSpace: 'nowrap' });

const raw = xcss({
  padding: 'space.100',
  backgroundColor: 'color.background.neutral',
  borderRadius: 'radius.small',
  overflow: 'auto',
  maxHeight: '16rem',
});

const CONSENT = {
  requested: 'inprogress',
  pledged: 'success',
  trained: 'success',
  declined: 'removed',
  expired: 'default',
} as const;

function ConsentChip({ c }: { c: Candidate }) {
  const extra = (
    <>
      {c.newToWork && <Lozenge appearance="new">new to this work</Lozenge>}
      {c.manual && <Lozenge>asked by hand</Lozenge>}
    </>
  );
  if (c.status === 'over capacity')
    return (
      <>
        <Lozenge appearance="moved">over capacity: {c.open} open items</Lozenge>
        {c.consent && <Lozenge appearance={CONSENT[c.consent]}>{c.consent}</Lozenge>}
        {extra}
      </>
    );
  if (!c.consent)
    return (
      <>
        <Lozenge>not asked</Lozenge>
        {extra}
      </>
    );
  return (
    <>
      <Lozenge appearance={CONSENT[c.consent]}>{c.consent}</Lozenge>
      {extra}
    </>
  );
}

/** The fragility label beside F, so "0.77" never stands alone (principle 3). */
const FragilityChip = ({ label }: { label: PickView['item']['label'] }) => (
  <Lozenge appearance={label === 'high' ? 'removed' : label === 'medium' ? 'moved' : 'default'}>
    {label}
  </Lozenge>
);

/** Whether two scores differ as shown (two decimals). */
const changed = (a: number, b: number) => a.toFixed(2) !== b.toFixed(2);

/** Fragility in words; the scores (F, K) only on hover (Step 5: maths out of the main UI). */
function BeforeAfter({ item }: { item: PickView['item'] }) {
  const b = item.before;
  const moved = b && changed(b.F, item.F);
  const trend = moved ? (item.F < (b?.F ?? 0) ? 'falling' : 'rising') : null;
  const n = item.knowers.length;
  return (
    <Tooltip
      content={`Fragility score F ${item.F.toFixed(2)} (importance × how concentrated the knowledge is); effective number of people who know it, K ${item.K.toFixed(2)}${b ? `. Since the scan of ${b.scoredOn}: F ${b.F.toFixed(2)} → ${item.F.toFixed(2)}, K ${b.K.toFixed(2)} → ${item.K.toFixed(2)}` : ''}.`}
    >
      {/* The count is its own line: in the narrow issue panel an inline "· N people…" wrapped
          onto a line that started with a stray dot (live 11 Dec). */}
      <Stack space="space.050">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text>Fragility:</Text>
          <FragilityChip label={item.label} />
          {trend && b && (
            <Text>
              {trend} ({b.F.toFixed(2)} → <Text weight="bold">{item.F.toFixed(2)}</Text>) since{' '}
              {b.scoredOn}
            </Text>
          )}
        </Inline>
        <Text color="color.text.subtle">
          {n} {n === 1 ? 'person really knows' : 'people really know'} this
        </Text>
      </Stack>
    </Tooltip>
  );
}

/**
 * True while the element is narrower than `px` (the Jira issue sidebar is ~300–400 px).
 * https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver
 */
function useNarrow(px: number) {
  const [narrow, setNarrow] = useState(false);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setNarrow((e?.contentRect.width ?? px) < px));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, px]);
  return [narrow, setEl] as const;
}

/**
 * What a citation is, from its target: "PAY-3 comment", "page" (a section of a linked page,
 * id "<pageId>#<n>") or "page comment".
 */
export function citeLabel(id: string, target: string | undefined): string {
  if (!target) return 'comment';
  if (target.startsWith('page:')) return id.includes('#') ? 'page' : 'page comment';
  return `${target} comment`;
}

/** Text with "[comment 84921]" markers turned into links to the comment, like decisions. */
function Cited({
  text,
  citations,
  cite,
}: {
  text: string;
  citations: Record<string, string>;
  cite: (id: string) => void;
}) {
  const parts = splitCitations(text);
  if (parts.length === 1 && parts[0]?.kind === 'text') return <Text>{text}</Text>;
  return (
    <Inline space="space.050" alignBlock="center" shouldWrap>
      {parts.map((p, i) =>
        p.kind === 'text' ? (
          <Text key={i}>{p.text}</Text>
        ) : citations[p.id] ? (
          <Button key={i} spacing="compact" appearance="subtle" onClick={() => cite(p.id)}>
            {citeLabel(p.id, citations[p.id])}
          </Button>
        ) : (
          // An id the brief's sources don't hold is shown as plain text, never as a link.
          <Text key={i} color="color.text.subtle">
            ({p.id.includes('#') ? 'page' : 'comment'} {p.id})
          </Text>
        ),
      )}
    </Inline>
  );
}

function BriefView({ brief }: { brief: StoredBrief & { cached?: boolean } }) {
  const [showRaw, setShowRaw] = useState(false);
  const cite = (id: string) => {
    const target = brief.citations[id];
    // Relative URLs open without a prompt (router docs):
    // https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/router/
    if (!target) return;
    if (target.startsWith('page:'))
      void router.open(
        `/wiki/pages/viewpage.action?pageId=${encodeURIComponent(target.slice('page:'.length))}`,
      );
    else void router.open(`/browse/${target}?focusedCommentId=${encodeURIComponent(id)}`);
  };
  const b = brief.brief;
  return (
    <Stack space="space.150">
      {!b && (
        <SectionMessage appearance="warning" title="No brief">
          The model’s output failed the citation check twice, so nothing is shown. The dropped
          decisions are listed below.
        </SectionMessage>
      )}
      {b && (
        <>
          <Cited text={b.summary} citations={brief.citations} cite={cite} />
          {b.notIncluded.map((m) => (
            <Text key={m} color="color.text.subtle">
              Not included: {m}.
            </Text>
          ))}
          <Stack space="space.075">
            <Text weight="bold">Decisions & why</Text>
            {b.decisions.length === 0 && (
              <Text color="color.text.subtle">None found in the comments or linked pages.</Text>
            )}
            {b.decisions.map((d) => (
              <Inline key={d.commentId + d.text} space="space.100" alignBlock="start">
                <Text>• {d.text}</Text>
                {(d.commentIds ?? [d.commentId]).map((id) => (
                  <Button key={id} spacing="compact" appearance="subtle" onClick={() => cite(id)}>
                    {citeLabel(id, brief.citations[id])}
                  </Button>
                ))}
              </Inline>
            ))}
          </Stack>
          {b.openQuestions.length > 0 && (
            <Stack space="space.050">
              <Text weight="bold">Open questions</Text>
              {b.openQuestions.map((q) => (
                <Cited key={q} text={`• ${q}`} citations={brief.citations} cite={cite} />
              ))}
            </Stack>
          )}
          {b.risks.length > 0 && (
            <Stack space="space.050">
              <Text weight="bold">Risks while the owner is out</Text>
              {b.risks.map((r) => (
                <Cited key={r} text={`• ${r}`} citations={brief.citations} cite={cite} />
              ))}
            </Stack>
          )}
        </>
      )}
      <Text size="small" color="color.text.subtle">
        {brief.recheckedFrom
          ? `${brief.model} · re-checked with today’s citation check, no AI call · $0`
          : `${brief.model} · ${brief.attempts} call${brief.attempts === 1 ? '' : 's'} · ${
              brief.inputTokens + brief.outputTokens
            } tokens · $${brief.costUsd.toFixed(4)}`}
        {brief.cached ? ' · reused: its sources and the citation check haven’t changed' : ''}
        {brief.dropped.length
          ? ` · ${brief.dropped.length} decision${brief.dropped.length === 1 ? '' : 's'} dropped by the citation check`
          : ''}
      </Text>
      {brief.dropped.map((d) => (
        <Text key={d.text + d.commentId} size="small" color="color.text.subtle">
          Dropped: “{d.text}” ({d.why})
        </Text>
      ))}
      <Box>
        <Button spacing="compact" appearance="subtle" onClick={() => setShowRaw(!showRaw)}>
          {showRaw ? 'Hide' : 'Show'} raw model output
        </Button>
      </Box>
      {showRaw && (
        <Box xcss={raw}>
          <Text size="small">
            <code>{JSON.stringify(brief.raw, null, 2)}</code>
          </Text>
        </Box>
      )}
    </Stack>
  );
}

export function ItemPanel({
  unitId,
  onClose,
  focusBrief = false,
}: {
  unitId: string;
  /** Opened from the welcome strip's "Draft" step: scroll to the brief once loaded. */
  focusBrief?: boolean;
  /** Absent in the Jira issue panel, which Jira itself collapses. */
  onClose?: () => void;
}) {
  const [view, setView] = useState<PickView | null>(null);
  const [brief, setBrief] = useState<(StoredBrief & { cached?: boolean }) | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Candidate | null>(null);
  const [result, setResult] = useState<PlanResult | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [narrow, measure] = useNarrow(400);

  // "Draft" from the welcome strip: bring the brief section into view, and focus it.
  useEffect(() => {
    if (!focusBrief || !view) return;
    const el = document.getElementById(BRIEF_ID);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el?.focus({ preventScroll: true });
  }, [focusBrief, view]);

  const load = useCallback(async () => {
    const v = await invoke('getItem', { unitId });
    setView(v);
    setBrief((b) => b ?? v.brief);
  }, [unitId]);

  // The parent keys this panel by unitId, so a new item starts from fresh state.
  useEffect(() => {
    invoke('getItem', { unitId }).then(
      (v) => {
        setView(v);
        setBrief(v.brief);
      },
      (e: unknown) => setError(e),
    );
  }, [unitId]);

  const act = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };

  if (!view)
    return (
      <Box xcss={card}>
        {error !== null ? <ErrorNote error={error} /> : <Spinner label="Loading understudies" />}
      </Box>
    );

  const { item, pick, plans, sample } = view;
  // Already shortlisted: up to 3 picks, then anyone flagged (over capacity, declined).
  const shown = pick?.candidates ?? [];
  const best = pick?.candidates.find((c) => c.status === 'eligible');
  const handPicked = (pick?.candidates ?? []).filter(
    (c) => c.manual && (c.consent === 'pledged' || c.consent === 'trained'),
  );
  const readOnly = sample;

  return (
    <Box xcss={card} ref={measure}>
      <Stack space="space.250">
        <Inline spread="space-between" alignBlock="center">
          <Heading size="medium">
            {item.key ? `${item.key} · ` : ''}
            {item.title}
          </Heading>
          {onClose && (
            <Button appearance="subtle" onClick={onClose}>
              Close
            </Button>
          )}
        </Inline>
        <Stack space="space.050">
          <BeforeAfter item={item} />
          <Text color="color.text.subtle">Known by {item.knowers.join(', ') || 'nobody'}.</Text>
        </Stack>
        {error !== null && <ErrorNote error={error} />}
        {view.scan.degraded && (
          <SectionMessage appearance="warning">
            {view.scan.summary} Some links may be missing, so this work can look less fragile than
            it is.
          </SectionMessage>
        )}
        {readOnly && (
          <SectionMessage appearance="discovery" title="Sample team: Northwind Payments">
            {WRITES_OFF} Everything else here is live: the backups, the plan and the recorded brief.
          </SectionMessage>
        )}
        {view.note && <Text>{view.note}</Text>}

        {pick && (
          <Stack space="space.150">
            <Heading size="small">Suggested understudies</Heading>
            {view.newcomerOnly && (
              <SectionMessage appearance="warning" title="Only newcomers are free">
                {view.newcomerOnly}
              </SectionMessage>
            )}
            {pick.noSafeBackup && (
              <SectionMessage appearance="warning" title="No safe backup">
                {pick.noSafeBackup}
              </SectionMessage>
            )}
            {shown.map((c) => {
              const canAsk =
                !readOnly && c.status === 'eligible' && (!c.consent || c.consent === 'expired');
              const who = (
                <Stack space="space.050">
                  {/* The name never breaks mid-word; chips wrap after it. */}
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Box xcss={noWrap}>
                      <Text weight="bold">{c.name}</Text>
                    </Box>
                    <ConsentChip c={c} />
                  </Inline>
                  <Text color="color.text.subtle">{c.reason}</Text>
                </Stack>
              );
              const Row = narrow ? Stack : Inline;
              return (
                <Row
                  key={c.id}
                  space={narrow ? 'space.075' : 'space.150'}
                  {...(narrow
                    ? {}
                    : { alignBlock: 'start' as const, spread: 'space-between' as const })}
                >
                  {who}
                  {readOnly && c.status === 'eligible' && (
                    <Tooltip content={WRITES_OFF}>
                      <Button isDisabled>Ask to be backup</Button>
                    </Tooltip>
                  )}
                  {canAsk && (
                    <Button
                      isDisabled={busy !== null}
                      onClick={() =>
                        void act('ask', async () => {
                          await invoke('askBackup', { unitId, personId: c.id });
                          await load();
                        })
                      }
                    >
                      Ask to be backup
                    </Button>
                  )}
                </Row>
              );
            })}
            <Text size="small" color="color.text.subtle">
              Picked from who works closest to this in the Teamwork Graph, with room in their
              workload. The person asked accepts or declines in Understudy; a decline hides them for
              30 days.
            </Text>
            {!readOnly && (
              <AskSomeoneElse
                unitId={unitId}
                onAsked={async (name) => {
                  setAsked(`Asked ${name} to be the backup.`);
                  await load();
                }}
                disabled={busy !== null}
              />
            )}
            {asked && <SectionMessage appearance="success">{asked}</SectionMessage>}
          </Stack>
        )}

        {pick && pick.plan.length > 0 && (
          <Stack space="space.075">
            <Heading size="small">Learn-by-doing plan{best ? ` for ${best.name}` : ''}</Heading>
            {pick.plan.map((s, i) => (
              <Text key={s}>
                {i + 1}. {s}
              </Text>
            ))}
          </Stack>
        )}

        {item.key && (
          <Stack space="space.100">
            <div id={BRIEF_ID} tabIndex={-1}>
              <Heading size="small">Handover brief</Heading>
            </div>
            {brief?.model === SAMPLE_BRIEF_MODEL && (
              <Text size="small" color="color.text.subtle">
                Recorded sample brief: replayed through the same citation check, with no AI call.
              </Text>
            )}
            {!brief && view.briefNote && <Text color="color.text.subtle">{view.briefNote}</Text>}
            {brief ? (
              <BriefView brief={brief} />
            ) : (
              <Text color="color.text.subtle">
                A short brief of the item with the decisions made and why, each linked to the
                comment it comes from. Written by Forge LLM, about $0.01 per brief.
              </Text>
            )}
            {!readOnly && (
              <Box>
                <Button
                  isDisabled={busy !== null}
                  onClick={() =>
                    void act('brief', async () =>
                      setBrief(await invoke('generateBrief', { unitId })),
                    )
                  }
                >
                  {busy === 'brief'
                    ? 'Writing…'
                    : brief
                      ? 'Regenerate if sources changed'
                      : 'Generate brief'}
                </Button>
              </Box>
            )}
          </Stack>
        )}

        {pick && item.key && (
          <Stack space="space.100">
            <Heading size="small">Handover plan</Heading>
            {plans.map((p) => (
              <Inline key={p.id} space="space.100" alignBlock="center" shouldWrap>
                <Text>
                  Plan for {p.backupName}, created {p.createdAt.slice(0, 10)} ({p.steps.length}{' '}
                  steps
                  {p.briefId ? ', with the brief' : ''}).
                </Text>
                <JiraStatus
                  plan={p}
                  busy={busy !== null}
                  onRetry={
                    readOnly
                      ? undefined
                      : () =>
                          void act('plan', async () => {
                            setResult(await invoke('retryJira', { planId: p.id }));
                            await load();
                          })
                  }
                />
              </Inline>
            ))}
            {result?.status === 'created' && result.jira.state === 'created' && (
              <SectionMessage appearance="success">
                Plan saved ·{' '}
                {result.jira.kind === 'comment'
                  ? `Jira comment on ${result.jira.issueKey}`
                  : `Jira ${result.jira.kind === 'subtask' ? 'sub-task' : 'task'} ${result.jira.issueKey}`}
                {result.jira.reused ? ' (the open handover from an earlier plan, linked)' : ''}.
              </SectionMessage>
            )}
            {result?.status === 'created' && result.jira.state === 'failed' && (
              <SectionMessage appearance="warning" title="Plan saved; the Jira write failed">
                {result.jira.error} Use Retry: it never creates a second Jira item.
              </SectionMessage>
            )}
            {result?.status === 'already done' && (
              <SectionMessage appearance="information">{result.note}</SectionMessage>
            )}
            {result?.status === 'error' && (
              <SectionMessage appearance="error">{result.error}</SectionMessage>
            )}
            {readOnly && best && (
              <Tooltip content={WRITES_OFF}>
                <Button appearance="primary" isDisabled>
                  Create handover plan
                </Button>
              </Tooltip>
            )}
            {!readOnly && (best || handPicked.length > 0) && (
              <Inline space="space.100" shouldWrap>
                {best && (
                  <Button
                    appearance="primary"
                    isDisabled={busy !== null}
                    onClick={() => setConfirming(best)}
                  >
                    Create handover plan{handPicked.length ? ` with ${best.name}` : ''}
                  </Button>
                )}
                {/* Hand-picked backups who said yes (any status: over capacity is confirmed). */}
                {handPicked
                  .filter((c) => c.id !== best?.id)
                  .map((c) => (
                    <Button key={c.id} isDisabled={busy !== null} onClick={() => setConfirming(c)}>
                      Create handover plan with {c.name}
                    </Button>
                  ))}
              </Inline>
            )}
          </Stack>
        )}
      </Stack>

      <ModalTransition>
        {confirming && (
          <Modal onClose={() => setConfirming(null)} width="medium">
            <ModalHeader hasCloseButton>
              <ModalTitle>Create a handover plan?</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.100">
                <Text>
                  Understudy will save a handover plan for {item.key} naming {confirming.name} as
                  the backup, with the {confirming.plan.length} learn-by-doing steps
                  {brief?.brief ? ' and the brief' : ''}.
                </Text>
                <Text color="color.text.subtle">
                  This is the app’s one write: the plan is saved in Understudy and added to Jira as
                  one handover item (a child task of an epic, a sub-task of a story or task), once
                  per item, backup and day. An open Understudy handover for this item and backup
                  already in Jira is linked instead of a second one.
                  {confirming.consent === 'pledged' || confirming.consent === 'trained'
                    ? ''
                    : ` ${confirming.name} hasn’t agreed yet: ask them first if you can.`}
                </Text>
                {confirming.newToWork && (
                  <Text>
                    {confirming.name} is new to this work: the plan starts with orientation.
                  </Text>
                )}
                {confirming.status === 'over capacity' && (
                  <SectionMessage appearance="warning" title="Over capacity">
                    {confirming.name} is over capacity: {confirming.open} open items. Creating the
                    plan adds to that.
                  </SectionMessage>
                )}
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setConfirming(null)}>
                Cancel
              </Button>
              <Button
                isDisabled={busy !== null}
                onClick={() =>
                  void act('plan', async () => {
                    const r = await invoke('createPlan', {
                      unitId,
                      backupAccountId: confirming.id,
                      acceptOverCapacity: confirming.status === 'over capacity',
                    });
                    setResult(r);
                    setConfirming(null);
                    await load();
                  })
                }
                appearance={confirming.status === 'over capacity' ? 'warning' : 'primary'}
              >
                {confirming.status === 'over capacity' ? 'Create plan anyway' : 'Create plan'}
              </Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Box>
  );
}
