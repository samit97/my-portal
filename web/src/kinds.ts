/** What each list looks like in the web app. Field names match server/src/kinds.js. */
export type FieldType = 'text' | 'long' | 'date' | 'month' | 'int' | 'bool' | 'url' | 'choice';
export interface FieldUI {
  name: string; label: string; type: FieldType;
  options?: { value: string; label: string }[];
  required?: boolean; placeholder?: string; help?: string;
  wide?: boolean; // takes the full row in the form
  hideInForm?: boolean;
  default?: unknown;
}
export interface KindUI {
  kind: string; label: string; single: string; icon: string; path: string;
  blurb: string; titleField: string; dateField?: string; statusField?: string;
  fields: FieldUI[];
  columns: string[]; // shown in the list table
  filters?: string[]; // choice fields offered as filter chips
  empty: string;
}

const opts = (...xs: [string, string][]) => xs.map(([value, label]) => ({ value, label }));

export const STATUS_STYLE: Record<string, string> = {
  // applications
  planned: 'st-grey', preparing: 'st-amber', applied: 'st-green', review: 'st-blue', interview: 'st-violet', offer: 'st-green', accepted: 'st-green', rejected: 'st-red', withdrawn: 'st-grey',
  // reading
  'to-read': 'st-grey', reading: 'st-blue', done: 'st-green',
  // progress
  'on-track': 'st-blue', blocked: 'st-red', milestone: 'st-amber',
  // papers
  idea: 'st-grey', drafting: 'st-blue', submitted: 'st-violet', 'under-review': 'st-amber', revision: 'st-amber', published: 'st-green',
  // goals / tasks
  active: 'st-blue', dropped: 'st-grey', high: 'st-red', normal: 'st-blue', low: 'st-grey',
};

export const APP_STATUSES = opts(['planned', '🗓 Planned'], ['preparing', '✍️ Preparing'], ['applied', '📨 Submitted'], ['review', '🧐 Submitted / Under review'], ['interview', '🎤 Interview'], ['offer', '🎉 Offer'], ['accepted', '✅ Accepted'], ['rejected', '✖ Not selected'], ['withdrawn', '↩ Withdrawn']);
export const PAPER_STATUSES = opts(['idea', '💡 Idea'], ['drafting', '✍️ Drafting'], ['submitted', '📨 Submitted'], ['under-review', '🧐 Under review'], ['revision', '🔁 Revision'], ['accepted', '✅ Accepted'], ['published', '📗 Published']);

export const KINDS: Record<string, KindUI> = {
  notes: {
    kind: 'notes', label: 'Daily notes', single: 'note', icon: '📓', path: '/notes', titleField: 'title', dateField: 'date',
    blurb: 'One page per day: what you did, ideas, things to remember.',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'title', label: 'Title', type: 'text', placeholder: 'Optional headline for the day' },
      { name: 'mood', label: 'How did the day go?', type: 'choice', options: opts(['', '—'], ['great', '🤩 Great'], ['good', '🙂 Good'], ['okay', '😐 Okay'], ['low', '😔 Low']) },
      { name: 'tags', label: 'Tags', type: 'text', placeholder: 'e.g. simulation, writing' },
      { name: 'body', label: 'Notes', type: 'long', wide: true },
    ],
    columns: ['date', 'title', 'mood', 'tags'], empty: 'No notes yet. Start with today.',
  },
  reading: {
    kind: 'reading', label: 'Reading list', single: 'reading item', icon: '📚', path: '/reading', titleField: 'title', statusField: 'status',
    blurb: 'Papers and books to read, reading now, and done, with your notes.',
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true, wide: true },
      { name: 'authors', label: 'Authors', type: 'text' },
      { name: 'venue', label: 'Journal / source', type: 'text' },
      { name: 'year', label: 'Year', type: 'int' },
      { name: 'link', label: 'Link (DOI, arXiv, PDF)', type: 'url' },
      { name: 'kind', label: 'Type', type: 'choice', options: opts(['paper', 'Paper'], ['book', 'Book'], ['review', 'Review'], ['thesis', 'Thesis'], ['article', 'Article'], ['talk', 'Talk / video'], ['other', 'Other']), default: 'paper' },
      { name: 'status', label: 'Status', type: 'choice', options: opts(['to-read', '📥 To read'], ['reading', '📖 Reading'], ['done', '✅ Done']), default: 'to-read' },
      { name: 'priority', label: 'Priority', type: 'choice', options: opts(['3', '★★★ Must read'], ['2', '★★ Soon'], ['1', '★ Someday']), default: '1' },
      { name: 'tags', label: 'Tags', type: 'text', placeholder: 'e.g. 21-cm, methods' },
      { name: 'finished_on', label: 'Finished on', type: 'date' },
      { name: 'notes', label: 'Notes / summary', type: 'long', wide: true },
    ],
    columns: ['title', 'authors', 'year', 'status', 'tags'], filters: ['status'], empty: 'Nothing on your reading list yet.',
  },
  progress: {
    kind: 'progress', label: 'Research progress', single: 'progress entry', icon: '🔬', path: '/progress', titleField: 'title', dateField: 'date', statusField: 'status',
    blurb: 'Log what moved forward on each project, and what comes next.',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'project', label: 'Project', type: 'text', placeholder: 'e.g. EoR foreground paper' },
      { name: 'title', label: 'What happened', type: 'text', required: true, wide: true },
      { name: 'status', label: 'Status', type: 'choice', options: opts(['on-track', '🟢 On track'], ['milestone', '🏁 Milestone'], ['blocked', '🛑 Blocked'], ['done', '✅ Done']), default: 'on-track' },
      { name: 'hours', label: 'Hours (optional)', type: 'int' },
      { name: 'body', label: 'Details', type: 'long', wide: true },
      { name: 'next_steps', label: 'Next steps', type: 'long', wide: true },
    ],
    columns: ['date', 'project', 'title', 'status'], filters: ['status'], empty: 'No progress logged yet.',
  },
  meetings: {
    kind: 'meetings', label: 'Meetings', single: 'meeting', icon: '🤝', path: '/meetings', titleField: 'title', dateField: 'date',
    blurb: 'Meetings with your PI, collaborators and interviews: agenda, notes, action items.',
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'time', label: 'Time', type: 'text', placeholder: '14:30' },
      { name: 'title', label: 'Meeting', type: 'text', required: true },
      { name: 'with_whom', label: 'With', type: 'text', placeholder: 'e.g. Prof. X, group' },
      { name: 'place', label: 'Place', type: 'text' },
      { name: 'link', label: 'Video link', type: 'url' },
      { name: 'agenda', label: 'Agenda', type: 'long', wide: true },
      { name: 'notes', label: 'Notes', type: 'long', wide: true },
      { name: 'actions', label: 'Action items (one per line)', type: 'long', wide: true },
    ],
    columns: ['date', 'time', 'title', 'with_whom'], empty: 'No meetings yet.',
  },
  tasks: {
    kind: 'tasks', label: 'Reminders & tasks', single: 'task', icon: '✅', path: '/tasks', titleField: 'title', dateField: 'due', statusField: 'priority',
    blurb: 'Things to do, with due dates. Application reminders live here too.',
    fields: [
      { name: 'title', label: 'Task', type: 'text', required: true, wide: true },
      { name: 'due', label: 'Due', type: 'date' },
      { name: 'priority', label: 'Priority', type: 'choice', options: opts(['high', '🔴 High'], ['normal', '🔵 Normal'], ['low', '⚪ Low']), default: 'normal' },
      { name: 'category', label: 'Category', type: 'choice', options: opts(['application', '🧳 Application'], ['research', '🔬 Research'], ['writing', '✍️ Writing'], ['admin', '🗂 Admin'], ['personal', '🏡 Personal']), default: 'research' },
      { name: 'link', label: 'Link', type: 'url' },
      { name: 'notes', label: 'Notes', type: 'long', wide: true },
      { name: 'done', label: 'Done', type: 'bool', hideInForm: true },
    ],
    columns: ['title', 'due', 'priority', 'category'], filters: ['category', 'priority'], empty: 'No tasks. Enjoy the calm!',
  },
  papers: {
    kind: 'papers', label: 'My papers', single: 'paper', icon: '📄', path: '/papers', titleField: 'title', statusField: 'status',
    blurb: 'Your own papers: published ones (import from ORCID) and the ones in the pipeline.',
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true, wide: true },
      { name: 'authors', label: 'Authors', type: 'text', wide: true },
      { name: 'venue', label: 'Journal / conference', type: 'text' },
      { name: 'year', label: 'Year', type: 'int' },
      { name: 'status', label: 'Stage', type: 'choice', options: PAPER_STATUSES, default: 'drafting' },
      { name: 'role', label: 'My role', type: 'choice', options: opts(['first author', 'First author'], ['corresponding', 'Corresponding'], ['co-author', 'Co-author']), default: 'co-author' },
      { name: 'kind', label: 'Type', type: 'choice', options: opts(['journal', 'Journal'], ['conference', 'Conference'], ['preprint', 'Preprint'], ['book chapter', 'Book chapter'], ['thesis', 'Thesis'], ['other', 'Other']), default: 'journal' },
      { name: 'doi', label: 'DOI', type: 'text', placeholder: '10.xxxx/...' },
      { name: 'link', label: 'Link', type: 'url' },
      { name: 'next_deadline', label: 'Next deadline (revision, resubmission…)', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'long', wide: true },
    ],
    columns: ['title', 'venue', 'year', 'status'], filters: ['status'], empty: 'No papers yet. Import them from ORCID or add one.',
  },
  goals: {
    kind: 'goals', label: 'Goals', single: 'goal', icon: '🎯', path: '/goals', titleField: 'title', dateField: 'target_date', statusField: 'status',
    blurb: 'Your 6-month, 1-year and long-term goals, with steps and progress.',
    fields: [
      { name: 'title', label: 'Goal', type: 'text', required: true, wide: true },
      { name: 'horizon', label: 'Horizon', type: 'choice', options: opts(['6-month', '6 months'], ['1-year', '1 year'], ['long-term', 'Long term (3–5 years)']), default: '6-month' },
      { name: 'area', label: 'Area', type: 'choice', options: opts(['research', '🔬 Research'], ['career', '🧭 Career'], ['publications', '📄 Publications'], ['skills', '🛠 Skills'], ['network', '🤝 Network'], ['personal', '🌱 Personal']), default: 'research' },
      { name: 'target_date', label: 'Target date', type: 'date' },
      { name: 'progress', label: 'Progress %', type: 'int', default: 0 },
      { name: 'status', label: 'Status', type: 'choice', options: opts(['active', 'Active'], ['done', 'Done 🎉'], ['dropped', 'Dropped']), default: 'active' },
      { name: 'why', label: 'Why it matters', type: 'long', wide: true },
      { name: 'steps', label: 'Steps (one per line; start a line with [x] when done)', type: 'long', wide: true, placeholder: '[x] Finish draft\n[ ] Send to co-authors\n[ ] Submit' },
    ],
    columns: ['title', 'horizon', 'progress', 'status'], empty: 'No goals yet.',
  },
  applications: {
    kind: 'applications', label: 'Applications', single: 'application', icon: '🧳', path: '/applications', titleField: 'position', dateField: 'deadline', statusField: 'status',
    blurb: 'Every postdoc / fellowship / faculty application: where it stands and what is due.',
    fields: [
      // the order of the table, the export and the template
      { name: 'institute', label: 'Institution', type: 'text' },
      { name: 'position', label: 'Position / Fellowship', type: 'text', required: true, placeholder: 'e.g. Postdoctoral Fellow in Radio Cosmology' },
      { name: 'country', label: 'Country', type: 'text' },
      { name: 'region', label: 'Region', type: 'text', placeholder: 'e.g. UK / Europe' },
      { name: 'deadline', label: 'Deadline / Date', type: 'date' },
      { name: 'deadline_text', label: 'Or deadline in words', type: 'text', placeholder: 'e.g. Dec 2026, Rolling' },
      { name: 'applied_on', label: 'Date Submitted / Updated', type: 'date' },
      { name: 'status', label: 'Status', type: 'choice', options: APP_STATUSES, default: 'planned' },
      { name: 'status_text', label: 'Status in my own words', type: 'text', placeholder: 'e.g. Submitted / Complete' },
      { name: 'ref', label: 'Ref. / App ID', type: 'text' },
      { name: 'contact', label: 'Contact / PI', type: 'text' },
      { name: 'source', label: 'Source', type: 'text', placeholder: 'e.g. Gmail, job board' },
      { name: 'notes', label: 'Action / Notes', type: 'long', wide: true },
      { name: 'next_step', label: 'Next step', type: 'text', wide: true },
      { name: 'link', label: 'Link', type: 'url', wide: true },
      { name: 'funding', label: 'Funding', type: 'text', placeholder: 'e.g. 2 years, own grant' },
      { name: 'documents', label: 'Documents', type: 'text', placeholder: 'CV, research statement, 3 letters' },
    ],
    columns: ['institute', 'position', 'country', 'region', 'deadline', 'applied_on', 'status', 'ref', 'contact', 'source', 'notes'], filters: ['status'], empty: 'No applications yet. Add one or import your Excel sheet.',
  },
};

export const NAV: { path: string; icon: string; label: string }[] = [
  { path: '/', icon: '🏠', label: 'Home' },
  { path: '/notes', icon: '📓', label: 'Daily notes' },
  { path: '/tasks', icon: '✅', label: 'Reminders & tasks' },
  { path: '/applications', icon: '🧳', label: 'Applications' },
  { path: '/progress', icon: '🔬', label: 'Research progress' },
  { path: '/reading', icon: '📚', label: 'Reading list' },
  { path: '/meetings', icon: '🤝', label: 'Meetings' },
  { path: '/papers', icon: '📄', label: 'My papers' },
  { path: '/goals', icon: '🎯', label: 'Goals' },
  { path: '/report', icon: '🗓', label: 'Monthly report' },
];

/** An application's status as shown in the table and the export: the owner's own words, or the name of the stage. */
export const appStatus = (r: any): string => r.status_text || optionLabel('applications', 'status', r.status).replace(/^\S+\s/, '');

export const optionLabel = (kind: string, field: string, value: unknown) => {
  const f = KINDS[kind]?.fields.find((x) => x.name === field);
  return f?.options?.find((o) => o.value === String(value ?? ''))?.label ?? String(value ?? '');
};
