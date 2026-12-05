# Repwise food database

## Status
- **Foods in the database: 25,000** across 43 categories (the limit was raised from 10,000 to 25,000). The old 368 seeded foods were removed by migration v13 and replaced by the Repwise catalogue. Member-created and imported foods are never deleted.
- How the catalogue is made (`src/ai/food-catalog.js`, with `catalog-base.js` and `catalog-dishes.js`): about 800 base ingredients with typical per-100 g values (IFCT and USDA style), a cooking model (water yield and oil absorbed), about 300 regional recipes with variants, and fitness combinations. Every record is checked by `checkFood`; the generator is deterministic, so every install gets the same list.
- **Honest labelling:** all of these are calculated from typical values, so each is marked `estimated`, never `verified`. There are no brand names. For lab-verified or branded foods, run the importer (below) on a machine with internet (USDA, Open Food Facts or your own CSV). Imported foods are kept next to the catalogue.
- About 570 everyday foods are flagged `popular` and appear as the default shortlist before a user types.
- Search: the nutrition page and the admin Foods list both have a category filter.

## What was added
- Migration v9 (additive; existing foods, meal logs and history untouched): `name_norm, aliases, brand, subcategory, description, prep, state, diet, sugar, sodium_mg, sat_fat, cholesterol_mg, data_source, external_id, verification, updated_at` plus indexes. Unknown nutrients stay NULL.
- `src/ai/food-data-extra.js`: ~110 ingredients (typical IFCT/USDA values) and ~180 home recipes. Recipe values per 100 g are **calculated** from ingredient grams and batch weight. Includes Odisha foods (dalma, pakhala, santula, ghanta tarkari, machha jhola, chhena poda), South/North/West Indian dishes, breads, sweets, beverages, Hindi/regional aliases.
- `src/food-import.js`: validation (range, macro-vs-calorie check), duplicate skipping (source+external ID, or normalised name+brand+state+prep), batch transactions. Raw vs cooked and full-fat vs low-fat stay separate.
- Seeding runs on startup only when catalogue records are missing (one transaction, a fraction of a second); repeat runs add nothing, and admin edits are kept.
- `scripts/import-foods.js` (`npm run import-foods -- --format usda|off|csv ...`, `--dry-run`, `--limit`): see the header of the file. Open Food Facts rows with incomplete labels are skipped, never filled in.

## Search and API
`GET /api/nutrition/foods?q=&category=&diet=veg|vegan|egg|nonveg&state=raw|cooked&verification=&brand=&limit=(max 100)&offset=`
returns `foods, total, offset, hasMore, categories`. Every word must match a name, alias or brand; exact/prefix matches rank first; typos of 1-2 letters are tolerated when nothing matches. Indexed, paginated; the browser never receives the full list. The food search box in Nutrition has a diet filter, per-100 g calories and macros, an "estimated" tag and "Show more".

## AI Nutrition Assistant
The model no longer receives the whole list. It gets a shortlist (max 200): the member's own foods, best matches for their request, and the core starter foods, filtered by diet if given. Each food carries `diet` and an `est` flag. The server still prices everything from stored values and rejects unknown IDs.

## Tests
`npm test`: 100 tests, 100 pass (92 existing + 8 new in `test/foods.test.js`: validity and uniqueness, idempotent seeding, alias/typo search, filters, pagination, privacy, importer rejects/dedupes, Open Food Facts parsing).
Not tested: the importer against the real USDA/OFF files (no network); the browser UI was syntax-checked only, not clicked through.

## Not done (out of scope for "only what is necessary")
Admin review screens for duplicates and user-submitted foods; separate categories/aliases/serving-size tables (one wide table is used instead); lab-verification badges.

## Sources and licences
USDA FoodData Central: public domain, cite as source. Open Food Facts: ODbL (attribution and share-alike apply to the database). IFCT 2017 (ICMR-NIN): values here are rounded typical figures; check their terms before bulk-copying the tables.
