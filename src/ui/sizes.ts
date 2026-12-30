import { HEIGHT, UNIT, WIDTH } from '../patch/patch.ts';
/** The cabinet in its own pixels: walnut cheeks, the top board, and rows with a rail above and below. */
export const CHEEK = 34, RAIL = 15, LID = 24, FOOT = 30;
export const ROW = HEIGHT + RAIL * 2, TOP = LID + RAIL, FULL = WIDTH * UNIT + CHEEK * 2;
