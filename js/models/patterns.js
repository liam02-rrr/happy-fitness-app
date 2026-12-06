// Bewegungsmuster: eine Ebene über den Übungen, je Muskelgruppe.
// core = Grundmuster, das in einem Training der Gruppe möglichst vorkommen sollte
// (wird in der Übungsauswahl vorausgewählt bzw. als „fehlt noch“ angezeigt).
// Eigene Muster liegen in den Einstellungen (customPatterns) und sind nie core.

export const PATTERNS = [
  { id: 'chest_press_flat', group: 'chest', label: 'Drücken flach', core: true },
  { id: 'chest_press_incline', group: 'chest', label: 'Drücken schräg', core: false },
  { id: 'chest_dips', group: 'chest', label: 'Dips', core: true },
  { id: 'chest_fly', group: 'chest', label: 'Isolation (Fly)', core: true },

  { id: 'back_vertical', group: 'back', label: 'Ziehen von oben', core: true },
  { id: 'back_horizontal', group: 'back', label: 'Ziehen von vorne', core: true },
  { id: 'back_lat_iso', group: 'back', label: 'Lat-Isolation', core: false },
  { id: 'back_traps', group: 'back', label: 'Trapez', core: false },
  { id: 'back_lower', group: 'back', label: 'Unterer Rücken', core: false },
  { id: 'back_hang', group: 'back', label: 'Halten (Hängen)', core: false },

  { id: 'shoulder_press', group: 'shoulders', label: 'Drücken über Kopf', core: true },
  { id: 'shoulder_front', group: 'shoulders', label: 'Vorne heben', core: false },
  { id: 'shoulder_side', group: 'shoulders', label: 'Seitlich heben', core: true },
  { id: 'shoulder_rear', group: 'shoulders', label: 'Hintere Schulter', core: true },
  { id: 'shoulder_special', group: 'shoulders', label: 'Spezial', core: false },

  { id: 'arms_biceps', group: 'arms', label: 'Bizeps', core: true },
  { id: 'arms_triceps', group: 'arms', label: 'Trizeps', core: true },
  { id: 'arms_forearm', group: 'arms', label: 'Unterarm / Griff', core: false },

  { id: 'legs_squat', group: 'legs', label: 'Kniebeuge', core: true },
  { id: 'legs_hinge', group: 'legs', label: 'Hüftbeuge', core: true },
  { id: 'legs_single', group: 'legs', label: 'Einbeinig', core: true },
  { id: 'legs_quad_iso', group: 'legs', label: 'Isolation vorne', core: true },
  { id: 'legs_ham_iso', group: 'legs', label: 'Isolation hinten', core: true },

  { id: 'hips_glutes', group: 'hips', label: 'Gesäß', core: true },
  { id: 'hips_abduction', group: 'hips', label: 'Abduktion', core: false },
  { id: 'hips_adduction', group: 'hips', label: 'Adduktion', core: false },

  { id: 'calves_raise', group: 'calves', label: 'Wadenheben', core: true },

  { id: 'core_flexion', group: 'core', label: 'Beugen', core: true },
  { id: 'core_rotation', group: 'core', label: 'Rotation', core: false },
  { id: 'core_antirotation', group: 'core', label: 'Anti-Rotation', core: false },
  { id: 'core_stability', group: 'core', label: 'Stabilität', core: false },
];

// Vordefinierte plus eigene Muster
export function allPatterns(settings) {
  const custom = (settings?.customPatterns ?? []).map((pattern) => ({ ...pattern, core: false, custom: true }));
  return [...PATTERNS, ...custom];
}

export function patternsForGroup(group, settings) {
  return allPatterns(settings).filter((pattern) => pattern.group === group);
}

export function patternLabel(id, settings) {
  return allPatterns(settings).find((pattern) => pattern.id === id)?.label ?? null;
}

// Gültiges Muster einer Übung (passend zur Muskelgruppe), sonst null
export function patternOf(exercise, settings) {
  if (!exercise?.pattern) return null;
  return allPatterns(settings).find((pattern) => pattern.id === exercise.pattern && pattern.group === exercise.muscleGroup) ?? null;
}

export function newCustomPattern(group, label) {
  return { id: `custom_${crypto.randomUUID().slice(0, 8)}`, group, label: label.trim() };
}
