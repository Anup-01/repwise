// Training categories for the 360-exercise library. They match the categories used by the workout templates
// (Hypertrophy, Strength, Powerlifting, ...) so a plan, a template and an exercise all speak the same language.
// An exercise can belong to several categories: a push-up is Calisthenics, Home fitness and General fitness at once.
export const CATEGORIES = ['Hypertrophy', 'Strength', 'Powerlifting', 'Calisthenics', 'Conditioning', 'Athletic performance', 'Core stability', 'Home fitness', 'General fitness', 'Mobility'];

const MAIN = new Set(['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Calves']);
const WEIGHTED = new Set(['barbell', 'dumbbell', 'machine', 'cable', 'kettlebell']);
const HOME = new Set(['none', 'band', 'dumbbell', 'kettlebell']);
const COMPOUND = /press|squat|deadlift|row\b|pull-?up|chin-?up|lunge|dip\b|thrust|clean|snatch|swing|carry|pulldown|push-?up|step-?up|good morning/i;
const LIFTS = /squat|bench press|deadlift|overhead press|military press|good morning|barbell row|bent-over row|hip thrust|pause/i;
const POWER = /jump|bound|clean|snatch|throw|sprint|slam|swing|sled|box|plyo|push press|hop|skater|lateral|farmer|carry|clap|explosive/i;
const CARDIO = /burpee|jump|mountain|sprint|skater|jack|high knee|swing|thruster|battle|rope|shuttle|bear crawl|climber|row(ing)? machine|bike|run|shadow/i;
const STABLE = /plank|dead bug|bird dog|pallof|carry|hollow|stability|anti-|bear|suitcase|copenhagen|l-sit/i;
const STRETCH = /stretch|mobility|cat.?cow|child|pigeon|thoracic|hip opener|flow|rotation|circles|world'?s greatest/i;

export function deriveCategories({ name = '', muscle = '', equipment = '', level = '' }) {
  const out = new Set();
  const n = String(name), main = MAIN.has(muscle), weighted = WEIGHTED.has(equipment);
  if (muscle === 'Mobility' || STRETCH.test(n)) {
    out.add('Mobility'); out.add('General fitness'); if (HOME.has(equipment)) out.add('Home fitness');
    return CATEGORIES.filter((c) => out.has(c));
  }
  if (HOME.has(equipment)) out.add('Home fitness');
  if (main && !/jump/i.test(n)) out.add('Hypertrophy');
  if ((weighted || level === 'Advanced') && ['Chest', 'Back', 'Legs', 'Shoulders', 'Full Body'].includes(muscle) && COMPOUND.test(n)) out.add('Strength');
  if (equipment === 'barbell' && LIFTS.test(n)) out.add('Powerlifting');
  if (equipment === 'none' && (main || ['Core', 'Full Body'].includes(muscle))) out.add('Calisthenics');
  if (muscle === 'Conditioning' || muscle === 'Full Body' || CARDIO.test(n)) out.add('Conditioning');
  if (POWER.test(n) || (muscle === 'Conditioning' && level !== 'Beginner') || (muscle === 'Full Body' && weighted)) out.add('Athletic performance');
  if (muscle === 'Core' || STABLE.test(n)) out.add('Core stability');
  if (level !== 'Advanced') out.add('General fitness');
  if (!out.size) out.add('General fitness');
  return CATEGORIES.filter((c) => out.has(c));
}

// Fills in categories for exercises that have none yet. Safe to run on every start.
export function backfillCategories(db) {
  const up = db.prepare('UPDATE exercises SET categories=? WHERE id=?');
  db.exec('BEGIN');
  try { for (const r of db.prepare("SELECT id,name,muscle,equipment,level FROM exercises WHERE categories='[]'").all()) up.run(JSON.stringify(deriveCategories(r)), r.id); db.exec('COMMIT'); }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
