# AI API (Phase 2)

All endpoints need a logged-in session (401 otherwise). Errors are `{ "error": "..." }`. AI calls count against the member's daily allowance (429 when used up), return 503 when AI is not configured, and 502 when the vendor fails or keeps returning invalid output.

| Method and path | Purpose |
|---|---|
| `GET /api/ai/status` | `{ available, mock, streaming, disclaimer, usage }` |
| `GET /api/ai/usage` | `{ tier, dailyLimit, usedToday, remainingToday, resetsAt, tokensToday, byFeature, features }` |
| `GET /api/ai/admin/usage` | Administrators: provider, model, totals by day and feature |
| `GET/PUT /api/ai/profile` | Fitness profile (experience, goal, daysPerWeek, sessionMin, equipment, preferences, restrictions, diet, age, sex, heightCm, weightKg, activity, personalize) |
| `POST /api/ai/chat` | `{ conversationId?, message, stream? }`. With `stream: true` the reply is server-sent events: `delta {text}`, then `done {conversation, message, usage}` or `error {error}` |
| `GET /api/ai/conversations`, `GET/DELETE /api/ai/conversations/:id`, `DELETE /api/ai/conversations` | History, one chat, delete one, delete all |
| `POST /api/ai/progress/analyze` | `{ period: "week"\|"month" }`. Report with `narrative` and calculated `metrics`. Month needs a paid plan |
| `GET /api/progress/overview?period=` | Calculated numbers only (no AI, no allowance used) |
| `GET /api/progress/reports`, `GET/DELETE /api/progress/reports/:id` | Report history |
| `POST/GET /api/progress/strength`, `DELETE /api/progress/strength/:id` | Lift log with estimated 1RM (Epley) |
| `POST/GET /api/progress/metrics`, `DELETE /api/progress/metrics/:id` | Body weight, waist, body fat |
| `GET /api/nutrition/foods?q=&category=&limit=`, `POST /api/nutrition/foods`, `DELETE /api/nutrition/foods/:id` | Food database and the member's own foods |
| `GET/PUT /api/nutrition/targets` | Targets; `PUT {auto:true, goal}` uses the Mifflin-St Jeor estimate |
| `GET /api/nutrition/day?d=`, `GET /api/nutrition/summary?days=` | Day log and 7/14/30-day averages |
| `POST /api/nutrition/log`, `PATCH/DELETE /api/nutrition/items/:id` | Log foods (by `food_id` + `grams`, or a custom item with `estimate`) |
| `GET/POST /api/nutrition/plans`, `DELETE /api/nutrition/plans/:id`, `POST /api/nutrition/plans/:id/log` | Meal plans |
| `POST /api/ai/nutrition/analyze` | `{ task: suggest\|alternatives\|plan\|log_parse\|review_day, meal?, days?, foodId?, text?, notes? }` |
| `GET /api/workout/options`, `POST /api/workout/alternatives` | Generator options (library-backed) and replacement exercises |
| `POST /api/ai/workout/generate` | `{ mode: plan\|session, goal, level, days, durationMin, equipment[], muscles[], restrictions, preferences, useAi }` |
| `POST /api/ai/workout/review` | `{ plan }` or `{ planId }`; calculated checks plus AI review |
| `POST /api/training-plans` | Existing endpoint; accepts `source: ai\|rules\|manual` |
| `POST /api/training-plans/:id/complete`, `GET .../completions` | Mark a session done (logs a workout and lifts) |
| `GET/POST/DELETE /api/training-plans/:id/review`, `.../request-review` | Member side of trainer approval |
| `GET /api/trainer/plan-reviews`, `POST /api/trainer/plan-reviews/:id` | Trainer side: `{ decision: approved\|changes_requested, note }` |
