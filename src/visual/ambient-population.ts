/** Species budgets apply across the whole map, never relative to the player. */
export const AMBIENT_FISH = [
  { kind: 'koi', groups: 6, min: 3, max: 5, size: .63, depth: -.48, speed: .48, turn: .30, cohesion: .65, roam: 6, amp: .095, frequency: 5.1, habitat: 'open' },
  { kind: 'tang', groups: 7, min: 3, max: 6, size: .57, depth: -.60, speed: .60, turn: .85, cohesion: .36, roam: 4, amp: .070, frequency: 5.4, habitat: 'reef' },
  { kind: 'anthias', groups: 5, min: 4, max: 8, size: .57, depth: -.36, speed: 1.02, turn: 1.20, cohesion: .78, roam: 6, amp: .080, frequency: 5.7, habitat: 'open' },
  { kind: 'parrotfish', groups: 8, min: 1, max: 2, size: .67, depth: -.85, speed: .34, turn: .70, cohesion: .25, roam: 4, amp: .065, frequency: 4.8, habitat: 'reef' },
  { kind: 'perch', groups: 7, min: 2, max: 4, size: .58, depth: -.95, speed: .47, turn: .85, cohesion: .48, roam: 4, amp: .075, frequency: 5.0, habitat: 'plant' },
  { kind: 'bream', groups: 7, min: 2, max: 3, size: .62, depth: -1.20, speed: .36, turn: .62, cohesion: .50, roam: 4, amp: .070, frequency: 5.0, habitat: 'bottom' },
  { kind: 'puffer', groups: 10, min: 1, max: 1, size: .59, depth: -.80, speed: .22, turn: .80, cohesion: 0, roam: 3, amp: .045, frequency: 4.2, habitat: 'reef' },
  { kind: 'teal', groups: 6, min: 2, max: 3, size: .62, depth: -.65, speed: .56, turn: .85, cohesion: .45, roam: 5, amp: .075, frequency: 5.8, habitat: 'reef' },
  { kind: 'carp', groups: 3, min: 1, max: 2, size: .72, depth: -.95, speed: .46, turn: .6, cohesion: .3, roam: 5, amp: .075, frequency: 4.8, habitat: 'reef' },
] as const;
export type AmbientKind = typeof AMBIENT_FISH[number]['kind'];
export type FishProfile = typeof AMBIENT_FISH[number];
