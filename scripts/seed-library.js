import { openDb } from '../src/db.js';
import { seedLibraryContent } from '../src/content-seed.js';
const db = openDb();
const result = seedLibraryContent(db);
console.log(result.addedArticles || result.addedTemplates ? `Added ${result.addedArticles} articles and ${result.addedTemplates} workout templates; existing content was preserved.` : 'Content seed is already present; no existing content was changed.');
db.close();
