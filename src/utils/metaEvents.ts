/** Turns what Meta sends about comments and messages into a few plain events. Strangers write the texts: nothing is trusted here. */
export type MetaEvent = {
  network: 'Instagram' | 'Facebook';
  /** The Page or Instagram account that received it. */
  account: string;
  id: string;
} & (
  | { what: 'new'; kind: 'comment' | 'message'; personId: string; author: string; text: string; postRef: string }
  | { what: 'changed'; text: string }
  | { what: 'removed' }
);

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');

export function readMetaEvents(body: unknown): MetaEvent[] {
  const { object, entry } = obj(body);
  const network = object === 'instagram' ? 'Instagram' : object === 'page' ? 'Facebook' : null;
  if (!network) return [];
  const events: MetaEvent[] = [];
  for (const e of list(entry)) {
    const account = str(e.id);
    if (!account) continue;
    for (const change of list(e.changes)) {
      const v = obj(change.value);
      const from = obj(v.from);
      if (network === 'Instagram' && change.field === 'comments') {
        const [id, personId] = [str(v.id), str(from.id)];
        const author = str(from.username, 100);
        // What the business wrote itself comes back as well.
        if (!id || personId === account || from.self_ig_scoped_id) continue;
        events.push({ what: 'new', network, account, id, kind: 'comment', personId, author: author && `@${author}`, text: str(v.text, 5000), postRef: str(obj(v.media).id) });
      }
      if (network === 'Facebook' && change.field === 'feed' && v.item === 'comment') {
        const [id, personId] = [str(v.comment_id), str(from.id)];
        if (!id || personId === account) continue;
        if (v.verb === 'add') events.push({ what: 'new', network, account, id, kind: 'comment', personId, author: str(from.name, 100), text: str(v.message, 5000), postRef: str(v.post_id) });
        if (v.verb === 'edited') events.push({ what: 'changed', network, account, id, text: str(v.message, 5000) });
        if (v.verb === 'remove') events.push({ what: 'removed', network, account, id });
      }
    }
    for (const m of list(e.messaging)) {
      const message = obj(m.message);
      const [id, personId] = [str(message.mid, 500), str(obj(m.sender).id)];
      if (!id || !personId || personId === account || message.is_echo) continue;
      if (message.is_deleted) events.push({ what: 'removed', network, account, id });
      else events.push({ what: 'new', network, account, id, kind: 'message', personId, author: '', text: str(message.text, 5000), postRef: '' });
    }
  }
  return events;
}
