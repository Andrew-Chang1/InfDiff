export type Strength = 1 | 2 | 3; // 1 weak (dotted), 2 medium (thin), 3 strong (thick)

export const LINK_KINDS = ["Shared topic", "Supports", "Opposing view", "Follow-up", "Example of"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export interface Source {
  id: string;
  url: string | null;
  title: string;
  site: string;
  sharedBy: string;
  note: string;
  at: number;
}

export interface Todo {
  id: string;
  text: string;
  /** Who it's assigned to. */
  to: string;
  done: boolean;
  by: string;
  at: number;
}

export interface Piece {
  id: string;
  title: string;
  summary: string;
  topic: string;
  /** Weighted terms: the piece's position in meaning-space, used to find related pieces. */
  terms: Record<string, number>;
  createdAt: number;
  /** First entry is the main source; the rest are other coverage of the same thing. */
  sources: Source[];
  useful: { by: string; at: number }[];
  /** Missing on pieces saved before to-dos existed. */
  todos?: Todo[];
}

export interface Link {
  id: string;
  a: string;
  b: string;
  strength: Strength;
  kind: LinkKind;
  label: string;
  by: string; // "auto" or a teammate
  editedBy?: string;
  at: number;
}

export interface MapState {
  pieces: Piece[];
  links: Link[];
}

/** What we know about a page before it is placed on the map. */
export interface Draft {
  url: string | null;
  title: string;
  site: string;
  text: string;
  note: string;
  by: string;
  /** Set when copying a piece between maps, so it keeps its topic. */
  topic?: string;
}

/** Optional judgement from Claude; when absent, word overlap decides. */
export interface Analysis {
  title: string;
  summary: string;
  topic: string;
  duplicateOf: string | null;
  links: { to: string; strength: Strength; kind: LinkKind; label: string }[];
}

export type Op =
  | { type: "add"; draft: Draft; analysis?: Analysis | null }
  | { type: "useful"; pieceId: string; by: string }
  | { type: "editPiece"; pieceId: string; by: string; title?: string; topic?: string; note?: string }
  | { type: "removePiece"; pieceId: string; by: string }
  | { type: "addTodo"; pieceId: string; by: string; text: string; to: string }
  | { type: "setTodo"; pieceId: string; todoId: string; by: string; done?: boolean; to?: string }
  | { type: "removeTodo"; pieceId: string; todoId: string; by: string }
  | { type: "splitSource"; pieceId: string; sourceId: string; by: string }
  | { type: "setLink"; a: string; b: string; by: string; strength: Strength; kind: LinkKind; label: string }
  | { type: "removeLink"; linkId: string; by: string };

/** The records an operation changes. Stores write only these. */
export interface Patch {
  pieces: Piece[];
  links: Link[];
  dropPieces: string[];
  dropLinks: string[];
  /** The piece to show afterwards. */
  focus?: string;
  outcome?: "added" | "merged";
}

/** One mind map. Team spaces are shared; private ones stay in the person's browser. */
export interface Space {
  id: string;
  name: string;
  kind: "team" | "private";
  at: number;
  /** Who made it, when known. */
  by?: string;
}
