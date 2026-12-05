// Optional starter content: four short, general training articles so the Articles page is not empty on day one.
// It never overwrites anything (existing slugs are skipped). Edit or delete them in the admin area, and add a cover image there.
//   npm run seed-articles
import { openDb } from '../src/db.js';

const ARTICLES = [
  ['Progressive overload: how to keep getting stronger', 'progressive-overload', 'Training', ['strength', 'basics'],
    `Your body adapts to the work you give it. To keep improving, the work has to get a little harder over time. That idea is called **progressive overload**.\n\n## Ways to progress\n\n- Add a small amount of weight to the bar or dumbbell.\n- Do one more rep with the same weight.\n- Add a set.\n- Slow down the lowering part of the lift.\n- Rest a little less between sets.\n\n## A simple rule\n\nPick a rep range, such as 8 to 12. When you reach the top of the range on every set with good form, add weight and start again at the bottom. Change one thing at a time so you know what is working.\n\n## Keep a log\n\nIt is hard to progress if you cannot remember last week. Write down what you lifted, even if it is just a note on your phone.`],
  ['A simple warm-up before you lift', 'simple-warm-up', 'Training', ['warm-up', 'mobility'],
    `A good warm-up takes five to ten minutes and prepares you for the session ahead. It does not need to be complicated.\n\n## A basic routine\n\n- Two to three minutes of easy cardio, such as brisk walking or cycling.\n- Arm circles and hip circles to loosen the joints you are about to use.\n- A few bodyweight reps of your first exercise, such as squats or push-ups.\n- One or two light sets of your first lift before you add working weight.\n\n## What to avoid\n\nHolding long static stretches before heavy lifting is not necessary. Save those for after your session if you enjoy them. If something hurts during a warm-up, stop and get it checked rather than pushing through.`],
  ['Protein: how much do you actually need?', 'how-much-protein', 'Nutrition', ['protein', 'nutrition'],
    `Protein helps your body repair and build muscle after training. The right amount depends on your size, your goal and your overall diet.\n\n## A common starting point\n\nMany studies on people who lift weights find that gains level off at roughly **1.6 grams of protein per kilogram of body weight per day**. Some people aim a little higher. A 70 kg person would therefore aim for around 110 to 150 grams a day.\n\n## Spread it out\n\nIt helps to include a protein source in each meal, such as eggs, dairy, lentils, tofu, fish or chicken.\n\n## A note on health\n\nThis is general information, not medical advice. If you have kidney disease or another medical condition, ask your doctor before changing how much protein you eat.`],
  ['Why rest days are part of the plan', 'why-rest-days-matter', 'Recovery', ['recovery', 'sleep'],
    `You do not get stronger during the workout. You get stronger when your body recovers from it. Rest days are where that happens.\n\n## What to do on a rest day\n\n- Go for an easy walk.\n- Do light mobility work or gentle stretching.\n- Eat enough and drink water.\n- Keep your sleep routine steady.\n\n## Signs you may need more rest\n\nYour weights feel heavier than usual, your joints ache, or you dread sessions you normally enjoy. Taking an extra day off is better than forcing a bad session.\n\n## Sleep matters most\n\nMost adults do best with seven to nine hours. If you can only change one thing about recovery, start there.`],
];
const db = openDb(), now = new Date().toISOString();
const ins = db.prepare("INSERT INTO articles(title,slug,body,category,tags,cover_image,status,published_at,updated_at) VALUES(?,?,?,?,?,'','published',?,?)");
let added = 0;
ARTICLES.forEach(([t, s, c, tags, body], i) => {
  if (db.prepare('SELECT 1 FROM articles WHERE slug=?').get(s)) return;
  const at = new Date(Date.now() - (ARTICLES.length - i) * 864e5).toISOString(); ins.run(t, s, body, c, JSON.stringify(tags), at, now); added++;
});
console.log(added ? `Added ${added} starter article(s).` : 'Starter articles already exist. Nothing changed.');
db.close();
