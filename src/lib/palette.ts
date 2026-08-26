/**
 * Site tag colours.
 *
 * Drawn from Apple's system palette, using the darker accessible variant of
 * each hue so a tag dot and its label both clear AA on a white card. Blue is
 * deliberately absent: the interface reserves it for meaning (live, charted,
 * confirmed), so a site that happened to be created first should not get to
 * wear it.
 */
export const TAG_COLORS = [
  "#5856d6", // indigo
  "#248a3d", // green
  "#c93400", // orange
  "#8944ab", // purple
  "#008299", // teal
  "#d30f45", // pink
] as const;

/** Colour assigned to a tag when the user has not picked one. */
export const DEFAULT_TAG_COLOR = TAG_COLORS[0];
