export function record(state, setId, id, value) {
  const set = state[setId] ??= {};
  set[id] = {...set[id], ...value};
}
export const responded = a => Boolean(a?.pick || a?.unknown);
export const isCorrect = (q,pick) => pick != null && (q.acceptedAnswers ?? [q.answer]).includes(pick);
export function summarize(set, state) {
  const answers = state[set.id] ?? {};
  let correct = 0, wrong = 0, blank = 0, selfChecked = 0, gradable = 0, unknown = 0;
  const review = [];
  for (const q of set.questions) {
    const a = answers[q.id];
    if (q.answer !== null) gradable++;
    if (a?.unknown) unknown++;
    else if (!a?.pick) blank++;
    else if (q.answer === null) selfChecked++;
    else if (isCorrect(q,a.pick)) correct++;
    else wrong++;
    if ((q.answer !== null && a?.pick && !isCorrect(q,a.pick)) || a?.flag || a?.unknown) review.push(q.id);
  }
  const result = {correct, wrong, blank, review, answered:correct+wrong+selfChecked+unknown};
  if (unknown) result.unknown = unknown;
  if (gradable !== set.questions.length) Object.assign(result,{selfChecked,gradable});
  return result;
}
export function catalog(sets) {
  const groups = new Map();
  for (const set of sets) {
    if (!groups.has(set.course)) groups.set(set.course, []);
    groups.get(set.course).push(set);
  }
  return [...groups];
}

const backupFormat = 'knou-practice-progress';
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
// Round 1 keeps the original set ID in storage, sync and backups.
const roundSuffix = /:round:[0-9]{13}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const baseSetId = id => id.replace(roundSuffix, '');
export const newRoundId = setId => `${setId}:round:${String(Date.now()).padStart(13,'0')}-${crypto.randomUUID()}`;
export function roundIds(setId, state) {
  return [setId, ...Object.keys(state).filter(id => id !== setId && baseSetId(id) === setId).sort()];
}
export const exportProgress = state => JSON.stringify({format:backupFormat,version:1,progress:state});

export function importProgress(text, local, sets) {
  const backup = JSON.parse(text);
  if (!isRecord(backup) || backup.format !== backupFormat || backup.version !== 1 || !isRecord(backup.progress)) throw Error('Invalid backup');
  const state = {...local};
  let added = 0, conflicts = 0;
  const bank = new Map(sets.map(set => [set.id,set]));
  for (const [id,incoming] of Object.entries(backup.progress)) {
    const set = bank.get(id) ?? bank.get(baseSetId(id));
    if (!set) continue;
    if (!isRecord(incoming)) throw Error('Invalid set');
    const previous = local[id] ?? {};
    const merged = {...previous};
    if (merged.$current == null && set.questions.some(q => q.id === incoming.$current)) merged.$current = incoming.$current;
    if (merged.$view == null && ['single','scroll'].includes(incoming.$view)) merged.$view = incoming.$view;
    for (const q of set.questions) {
      if (!Object.hasOwn(incoming, q.id)) continue;
      const entry = incoming[q.id];
      if (!isRecord(entry)) throw Error('Invalid answer');
      const {pick,unknown,flag} = entry;
      const max = q.answer === null ? 1 : q.choices.length;
      if (pick != null && (!Number.isInteger(pick) || pick < 1 || pick > max)) throw Error('Invalid choice');
      if ([unknown,flag].some(v => v !== undefined && typeof v !== 'boolean') || (pick != null && unknown)) throw Error('Invalid status');
      if (!pick && !unknown && !flag) continue;
      const existing = previous[q.id];
      if (responded(existing) || existing?.flag) {
        if ((existing.pick ?? null) !== (pick ?? null) || Boolean(existing.unknown) !== Boolean(unknown) || Boolean(existing.flag) !== Boolean(flag)) conflicts++;
        continue;
      }
      merged[q.id] = {pick:pick ?? null,...(unknown === undefined ? {} : {unknown}),...(flag === undefined ? {} : {flag})};
      added++;
    }
    if (id === set.id || Object.keys(merged).length) state[id] = merged;
  }
  return {state,added,conflicts};
}

export function bindTheme() {
  const button = document.getElementById('theme-toggle');
  if (!button) return;
  const key = 'knou-practice:theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  let preference;
  try { preference = localStorage.getItem(key); } catch {}
  const apply = () => {
    const dark = preference === 'dark' || (preference !== 'light' && system.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    button.setAttribute('aria-pressed', String(dark));
    themeColor?.setAttribute('content', dark ? '#171a20' : '#f6f6f6');
  };
  button.addEventListener('click', () => {
    preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(key, preference); } catch {}
    apply();
  });
  system.addEventListener('change', apply);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) {
      preference = event.newValue;
      apply();
    }
  });
  window.addEventListener('pageshow', () => {
    try { preference = localStorage.getItem(key) ?? preference; } catch {}
    apply();
  });
  apply();
}
