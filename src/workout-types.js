// Workout types a member can log. The list is a convenience (search suggestions and chart groups); any short custom name is also accepted,
// so people can log what they actually do. Keep the groups in step with WG in public/index.html.
export const TYPE_GROUPS = {
  Strength: ['Strength', 'Weightlifting', 'Bodyweight', 'Calisthenics', 'Powerlifting', 'Bodybuilding', 'Kettlebell', 'Functional training', 'Resistance bands'],
  Cardio: ['Cardio', 'Running', 'Jogging', 'Walking', 'Brisk walking', 'Cycling', 'Swimming', 'Elliptical', 'Rowing', 'Stair climbing', 'Skipping rope', 'Treadmill', 'Hiking', 'Trekking', 'Aerobics', 'Zumba', 'Dance'],
  HIIT: ['HIIT', 'CrossFit', 'Circuit training', 'Tabata', 'Boot camp'],
  'Mind & mobility': ['Yoga', 'Pilates', 'Stretching', 'Mobility', 'Meditation', 'Tai chi', 'Surya namaskar'],
  Sports: ['Football', 'Cricket', 'Badminton', 'Tennis', 'Table tennis', 'Basketball', 'Volleyball', 'Boxing', 'Martial arts', 'Kabaddi', 'Hockey', 'Squash', 'Skating', 'Rock climbing', 'Golf'],
  Other: ['Other'],
};
export const TYPES = Object.values(TYPE_GROUPS).flat();
/** Returns the cleaned type name, or null when it is not usable. A known type keeps its own capitalisation. */
export function cleanType(t) {
  const s = String(t ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
  if (s.length < 2 || !/[\p{L}\p{N}]/u.test(s)) return null;
  return TYPES.find((x) => x.toLowerCase() === s.toLowerCase()) || s;
}
