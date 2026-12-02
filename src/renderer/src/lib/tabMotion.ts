// Which way a tab switch moves, for the page slide. No DOM, so it runs under tsx tests.

// The dock's order. Fixed, so closing the File tab still has a direction.
const ORDER = ['overview', 'graph', 'pulls', 'info', 'file']

/** 1 when `to` is right of `from` in the dock, -1 when left of it, 0 when unchanged. */
export function tabDirection(from: string, to: string): number {
  return Math.sign(ORDER.indexOf(to) - ORDER.indexOf(from))
}
