import type { Edge, Node } from "@sw3d/model";
import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";

/** World units per second while walking. */
export const WALK_SPEED = 8;
/** World units per second while Shift is held. */
export const FAST_SPEED = 24;
/** Camera height above the street, in world units. */
export const EYE_HEIGHT = 4;
/** Vertical field of view for the street camera, in degrees. */
export const CAMERA_FOV_DEGREES = 70;
/** Placeholder aspect ratio replaced on the first resize. */
export const INITIAL_CAMERA_ASPECT = 1;
/** Near clipping plane for the street camera. */
export const CAMERA_NEAR = 0.1;
/** Far clipping plane for the street camera. */
export const CAMERA_FAR = 2000;
/** Euler order so yaw and pitch stay independent while looking around. */
export const CAMERA_ROTATION_ORDER = "YXZ";
/** Yaw applied when the camera is placed back on a street. */
export const STREET_YAW = Math.PI;
/** Pitch applied when the camera is placed back on a street. Level gaze. */
export const STREET_PITCH = 0;
/** Gap below a right angle so pitch never looks straight up or down. */
export const PITCH_LIMIT_MARGIN = 0.05;
/** Radians of look change per pixel of pointer-lock movement. */
export const LOOK_RADIANS_PER_PIXEL = 0.002;
/** Longest simulation step, in seconds, so a stalled frame cannot teleport the camera. */
export const MAX_FRAME_SECONDS = 0.05;
/** Duration of the courtyard enter and leave camera glide, in milliseconds. */
export const EASE_DURATION_MS = 400;
/** Smallest courtyard span used when raising the overhead camera. */
export const OVERHEAD_MIN_SPAN = 8;
/** Extra height above the courtyard span for the overhead camera. */
export const OVERHEAD_CLEARANCE = 20;
/** Pitch that looks straight down from the overhead camera. */
export const OVERHEAD_PITCH = -Math.PI / 2;
/** Yaw applied while the overhead camera looks straight down. */
export const OVERHEAD_YAW = 0;
/** Base width of a dependency edge before its weight is applied. */
export const EDGE_WIDTH_BASE = 0.35;
/** Extra edge width added for each unit of edge weight. */
export const EDGE_WIDTH_PER_WEIGHT = 0.2;
/** Vertical thickness of a dependency-edge segment. */
export const EDGE_THICKNESS = 0.12;
/** Width of the invisible box used to aim at a thin road, in world units. */
export const EDGE_PICK_WIDTH = 1;
/** Height of the invisible road pick box. Shorter than `EDGE_THICKNESS`. */
export const EDGE_PICK_HEIGHT = 0.06;
/** Screen size of the aim plus, in CSS pixels. */
export const AIM_MARK_PX = 14;
/** Gap between the aim plus and its name, in CSS pixels. */
export const AIM_LABEL_GAP_PX = 10;

/** CSS classes toggled on the aim overlay. */
export const AIM_CLASS = {
  CAN_ENTER: "can-enter",
  LABEL_BELOW: "label-below",
} as const;

/** Where the aim ray is cast from. */
export const AIM_SOURCE = {
  CENTER: "center",
  POINTER: "pointer",
  NONE: "none",
} as const;

/** Where the aim ray is cast from. */
export type AimSource = (typeof AIM_SOURCE)[keyof typeof AIM_SOURCE];

/** Interaction that may request or release pointer lock. */
export const LOCK_INTERACTION = {
  ENTER_OVERHEAD: "enter-overhead",
  LEAVE_OVERHEAD_KEY: "leave-overhead-key",
  LEAVE_OVERHEAD_GLIDE: "leave-overhead-glide",
  CLICK: "click",
} as const;

/** Interaction that may request or release pointer lock. */
export type LockInteraction = (typeof LOCK_INTERACTION)[keyof typeof LOCK_INTERACTION];

/** Whether the canvas held pointer lock when the top-down view began. */
export interface LockMemory {
  /** True when pointer lock was held at the moment overhead view began. */
  heldBeforeOverhead: boolean;
}

/** The lock request and remembered state after one interaction. */
export interface LockTransition {
  /** True when the canvas should request pointer lock. */
  requestLock: boolean;
  /** Remembered lock state after this interaction. */
  heldBeforeOverhead: boolean;
}

/** Canvas rectangle in client pixels. */
export interface AimRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A client-pixel point. */
export interface AimPoint {
  x: number;
  y: number;
}

/** Width and depth of one walkable street cell, in world units. */
export const CELL_SIZE = 2;
/** Distance from a street cell's minimum corner to its center. */
export const CELL_CENTER_OFFSET = CELL_SIZE / 2;
/** Separator between x and z in a walkable-cell key. */
export const CELL_KEY_SEPARATOR = ",";
/** World document version this viewer can load. */
export const WORLD_VERSION = 1;

/** Fetched at startup; also named in the load-failure message. */
export const WORLD_URL = "./world.json";

/** CSS selectors for the viewer shell. */
export const VIEW_ELEMENT = {
  VERSION_MESSAGE: "#version-message",
  CANVAS: "#view",
  PANEL: "#panel",
  PANEL_NAME: "#panel-name",
  PANEL_KIND: "#panel-kind",
  PANEL_PATH: "#panel-path",
  PANEL_DEPENDS: "#panel-depends",
  PANEL_USED: "#panel-used",
  BREADCRUMB: "#breadcrumb",
  AIM: "#aim",
  AIM_LABEL: "#aim-label",
} as const;

/** Keyboard keys that move the camera along the street. */
export const MOVE_KEY = {
  FORWARD: "w",
  LEFT: "a",
  BACK: "s",
  RIGHT: "d",
  SPRINT: "Shift",
} as const;

/** Keyboard keys that change the courtyard or camera mode. */
export const ACTION_KEY = {
  OVERHEAD: "v",
  ENTER: "Enter",
  LEAVE: "Escape",
} as const;

/** Edge endpoint named by a dependency-list row. */
export const EDGE_END = {
  TO: "to",
  FROM: "from",
} as const;

/** Which endpoint of an edge a list row names. */
export type EdgeEnd = (typeof EDGE_END)[keyof typeof EDGE_END];

/** Node kind strings stored on a world document. */
export const NODE_KIND = {
  CITY: "city",
  DISTRICT: "district",
  BUILDING: "building",
  BOX: "box",
  PORTAL: "portal",
} as const satisfies Record<string, Node["kind"]>;

/** Node kinds this viewer reads from a world document. */
export type NodeKind = (typeof NODE_KIND)[keyof typeof NODE_KIND];

/** Edge kind strings stored on a world document. */
export const EDGE_KIND = {
  ROAD: "road",
  PORTAL: "portal",
} as const satisfies Record<string, Edge["kind"]>;

/** Edge kinds this viewer reads from a world document. */
export type EdgeKind = (typeof EDGE_KIND)[keyof typeof EDGE_KIND];

/** Node kinds drawn as courtyard footprints. The city itself is the ground, not a footprint. */
export type FootprintKind = Exclude<NodeKind, typeof NODE_KIND.CITY>;

/** Scene background color. */
export const BACKGROUND_COLOR = 0x111111;
/** Shared color for the ambient and directional lights. */
export const LIGHT_COLOR = 0xffffff;
/** Intensity of the scene's ambient light. */
export const AMBIENT_INTENSITY = 0.65;
/** Intensity of the directional sun light. */
export const SUN_INTENSITY = 0.8;
/** Directional light position in world units. */
export const SUN_POSITION = { x: 20, y: 40, z: 10 } as const;

/** Hex colors for dependency edges drawn on the ground. */
export const EDGE_COLOR = {
  PORTAL: 0x9c36b5,
  ROAD: 0xfab005,
} as const;

/** Hex colors for courtyard footprints, keyed by node kind. */
export const FOOTPRINT_COLOR: Record<FootprintKind, number> = {
  [NODE_KIND.DISTRICT]: 0x4c6ef5,
  [NODE_KIND.BUILDING]: 0xf59f00,
  [NODE_KIND.BOX]: 0x868e96,
  [NODE_KIND.PORTAL]: 0xae3ec9,
};

/** Wall plaque height before the face-fit scale, in world units. */
export const SIGN_HEIGHT = 1.2;
/** Space between the roof and the roof sprite's center, in world units. */
export const SIGN_GAP = 2;
/** How far a wall plaque sits outside its face, in world units. */
export const SIGN_WALL_OFFSET = 0.05;
/** Largest fraction of a face or of the roof the plaque may cover. */
export const SIGN_FIT = 0.8;
/** Canvas fill for a name-sign plaque. */
export const SIGN_PLAQUE = "#0e1116";
/** Canvas fill for name-sign glyphs. */
export const SIGN_TEXT = "#f4f6f8";

/** Which name plaque a mesh is. `userData.role` stores one of these. */
export const SIGN_ROLE = {
  WALL: "wall",
  ROOF: "roof",
} as const;

/** `userData.role` on a wall plane or a roof sprite. */
export type SignRole = (typeof SIGN_ROLE)[keyof typeof SIGN_ROLE];

/** A position on the ground plane. */
export interface XzPoint {
  x: number;
  z: number;
}

/** A position in the viewer, including height. */
export interface XyzPoint {
  x: number;
  y: number;
  z: number;
}

/**
 * Which street-movement keys are held.
 * Each property name is the corresponding `MOVE_KEY` letter.
 */
export interface MoveKeys {
  [MOVE_KEY.FORWARD]: boolean;
  [MOVE_KEY.LEFT]: boolean;
  [MOVE_KEY.BACK]: boolean;
  [MOVE_KEY.RIGHT]: boolean;
}

/** Keyboard state for street movement, including sprint. */
export interface Keys extends MoveKeys {
  /** True while the sprint key is held. */
  shift: boolean;
}

/** Tooltip text and whether the aim can be entered. */
export interface AimCue {
  /** Name under the mark, or null when the aim has nothing to show. */
  label: string | null;
  /** True when the aim is a district or building in the current courtyard. */
  enterable: boolean;
}

/** DOM nodes the street view reads and updates. */
export interface ViewerShell {
  canvas: HTMLCanvasElement;
  panel: HTMLElement;
  panelName: HTMLHeadingElement;
  panelKind: HTMLSpanElement;
  panelPath: HTMLSpanElement;
  panelDepends: HTMLUListElement;
  panelUsed: HTMLUListElement;
  crumb: HTMLElement;
  aim: HTMLElement;
  aimLabel: HTMLElement;
}

/** Three.js objects that render one street view. */
export interface StreetStage {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
}
