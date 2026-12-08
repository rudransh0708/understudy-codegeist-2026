// The Confluence byline's dynamic title and tooltip, per viewer: "Known only by Priya ·
// documents Billing retries". Read-only: it reads the viewer's cached scans, no graph call.
// https://developer.atlassian.com/platform/forge/manifest-reference/modules/confluence-content-byline-item/#dynamic-properties
import { handover } from './resolver';

interface Payload {
  extension?: { content?: { id?: string } };
}
interface Context {
  principal?: { accountId?: string };
}

/** Bylines are short; the rest is in the tooltip and the popup. */
const MAX_TITLE = 60;

export async function properties(payload: Payload, context: Context) {
  const viewer = context.principal?.accountId;
  const pageId = payload.extension?.content?.id;
  if (!viewer || !pageId) return { title: 'Understudy' };
  try {
    const b = await handover().pageBadge(viewer, pageId);
    const title = b.line.length > MAX_TITLE ? `${b.line.slice(0, MAX_TITLE - 1)}…` : b.line;
    return { title, tooltip: b.tooltip };
  } catch (err) {
    console.error('byline properties failed', err instanceof Error ? err.message : err);
    return { title: 'Understudy' };
  }
}
