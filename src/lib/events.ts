/** The questions the two-week pilot asks. */
export const EVENTS = {
  open_unprompted: "Opened on their own",
  open_prompted: "Opened from the clipper",
  traverse: "Moved from one piece to a linked one",
  link_edit: "Links added or corrected",
  share: "Pieces shared",
  leaderboard: "Leaderboard views",
} as const;
export type EventName = keyof typeof EVENTS;
