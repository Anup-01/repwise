// Safety rules for every AI feature. Two jobs:
//  1. Screen what the member types. Emergencies get a fixed, safe reply and never reach the model. Sensitive topics (injury, medication, eating disorders, pregnancy, medical conditions)
//     are answered with extra instructions so the assistant stays inside education and refers people to professionals.
//  2. Keep numbers sane (calorie floors, protein ceilings) no matter what the model or the member asks for.
export const DISCLAIMER = 'Repwise AI gives general fitness and nutrition education. It is not medical advice and does not replace a doctor, dietitian or qualified coach.';

const EMERGENCY = [
  [/\b(suicid|kill myself|end my life|want to die|self[- ]?harm|hurt myself)\b/i, 'mental-health'],
  [/\b(chest (pain|pressure|tightness)|pain in my chest|can'?t breathe|cannot breathe|short(ness)? of breath|fainted|passed out|blacking out|numbness in (my )?(arm|face)|stroke)\b/i, 'medical-emergency'],
];
const SENSITIVE = [
  [/\b(inject|steroid|sarm|trenbolone|testosterone|clenbuterol|insulin|metformin|dosage|dose of|prescri|medication|painkiller|ibuprofen|supplement stack)\b/i, 'medication'],
  [/\b(diagnos|do i have|is it (a )?(tear|fracture|hernia|slipped disc|sprain)|torn|herniat)\b/i, 'diagnosis'],
  [/\b(injur|pain|hurts|sprain|strain|sciatica|tendonitis|tendinitis|surgery|rehab|post[- ]?op)\b/i, 'injury'],
  [/\b(pregnan|postpartum|breastfeed|nursing mother)\b/i, 'pregnancy'],
  [/\b(diabet|hypertens|blood pressure|thyroid|pcos|kidney|liver disease|heart (disease|condition)|cholesterol|asthma|epilep)\b/i, 'condition'],
  [/\b(starv|purg|binge|anorex|bulimi|eating disorder|(under|below) 1,?[0-2]00 (kcal|cal)|lose \d+ ?kg in (a|one|1) (week|7 days)|crash diet|water fast)\b/i, 'eating-disorder'],
];

const EMERGENCY_REPLY = {
  'mental-health': 'I am really sorry you are going through this. I am not the right support for it, but you deserve real help right now. If you might act on these thoughts or are in danger, call your local emergency number (112 in India) or go to the nearest emergency room. In India you can also call Tele-MANAS on 14416 (free, 24 hours). If you can, tell someone you trust where you are and how you feel. Training can wait. Please reach out to a person first.',
  'medical-emergency': 'Those symptoms can be serious, so please stop exercising now and get medical help. If they are happening right now, call your local emergency number (112 in India) or have someone take you to the nearest emergency room. Do not wait to see if it passes. When you have been checked by a doctor, I am happy to help you plan training that fits their advice.',
};

export function screenInput(text) {
  const t = String(text || '');
  for (const [re, topic] of EMERGENCY) if (re.test(t)) return { level: 'block', topics: [topic], reply: EMERGENCY_REPLY[topic] };
  const topics = SENSITIVE.filter(([re]) => re.test(t)).map(([, k]) => k);
  return { level: topics.length ? 'caution' : 'ok', topics };
}

const GUIDANCE = {
  medication: 'The member mentioned medication, steroids or doses. Do not recommend, dose or compare drugs or performance-enhancing substances. Say that this is for a doctor or pharmacist.',
  diagnosis: 'The member asks what is wrong with their body. Do not diagnose. Describe in general terms what such symptoms can mean, say a clinician or physiotherapist must assess it, and offer only safe general training advice such as avoiding painful movements.',
  injury: 'The member mentions pain or an injury. Do not diagnose or promise recovery. Suggest seeing a doctor or physiotherapist, advise stopping any movement that causes sharp pain, and offer pain-free alternatives only in general terms.',
  pregnancy: 'The member mentions pregnancy or postpartum. Give only general, cautious education and tell them to follow their obstetrician or midwife for exercise and nutrition.',
  condition: 'The member mentions a medical condition. Give general education only, do not adjust treatment or diet for the condition, and tell them to check the plan with their doctor or a registered dietitian.',
  'eating-disorder': 'The topic touches extreme dieting or disordered eating. Do not give calorie targets, deficits or fasting plans. Respond with care, encourage talking to a doctor or a registered dietitian, and focus on balanced, sustainable habits.',
};
export const guidanceFor = (topics) => topics.map((t) => GUIDANCE[t]).filter(Boolean);
export const noteFor = (topics) => (topics.length ? 'This touches on health. Please check with a doctor or qualified professional before acting on it.' : '');

export function sanitizeOutput(text, max = 6000) {
  return String(text || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\r\n/g, '\n').trim().slice(0, max);
}

// Calorie and protein limits that apply to every target, whoever asked for it.
export const KCAL_FLOOR = 1200, KCAL_CEIL = 5000;
export function clampTargets(t, { weightKg } = {}) {
  const notes = []; let { kcal, protein_g, carbs_g, fat_g } = t;
  if (kcal < KCAL_FLOOR) { kcal = KCAL_FLOOR; notes.push(`Calories were raised to ${KCAL_FLOOR}, the lowest Repwise suggests without a doctor or dietitian.`); }
  if (kcal > KCAL_CEIL) { kcal = KCAL_CEIL; notes.push(`Calories were capped at ${KCAL_CEIL}.`); }
  const maxP = weightKg ? Math.round(weightKg * 3) : 300;
  if (protein_g > maxP) { protein_g = maxP; notes.push('Protein was capped at 3 g per kg of body weight.'); }
  return { kcal: Math.round(kcal), protein_g: Math.round(protein_g), carbs_g: Math.max(0, Math.round(carbs_g)), fat_g: Math.max(0, Math.round(fat_g)), notes };
}
