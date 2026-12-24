/**
 * dsh-wallpaper — rotation selection (pure).
 *
 * "Rotation" cycles the background through the wallpapers the user put on the
 * rotation list. It never touches Wallpaper Engine: it only decides which
 * wallpaper id becomes the current one.
 */
import { DEFAULT_INTERVAL_SECONDS, MAX_INTERVAL_SECONDS, MIN_INTERVAL_SECONDS } from './state.js'

/**
 * Keep the rotation list to ids that exist in the current library, in order,
 * without duplicates.
 * @param {unknown} ids - configured ids.
 * @param {Map<string, unknown> | Iterable<string> | null | undefined} known - library ids.
 * @param {Iterable<string> | null | undefined} [excluded] - ids hidden from the library.
 * @returns {string[]} usable ids.
 */
export function validRotationIds(ids, known, excluded = null) {
  const knownSet = known instanceof Map ? new Set(known.keys()) : new Set(known ?? [])
  const excludedSet = new Set(excluded ?? [])
  const seen = new Set()
  const result = []
  for (const id of Array.isArray(ids) ? ids : []) {
    if (typeof id !== 'string' || seen.has(id) || !knownSet.has(id) || excludedSet.has(id)) continue
    seen.add(id)
    result.push(id)
  }
  return result
}

/**
 * Clamp a rotation interval to the supported range.
 * @param {unknown} value - seconds.
 * @returns {number} whole seconds within [MIN_INTERVAL_SECONDS, MAX_INTERVAL_SECONDS].
 */
export function clampIntervalSeconds(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_INTERVAL_SECONDS
  return Math.min(MAX_INTERVAL_SECONDS, Math.max(MIN_INTERVAL_SECONDS, Math.round(value)))
}

/**
 * Pick the next wallpaper.
 *
 * `random` never repeats the current wallpaper when there is a choice;
 * `sequential` walks the list in order and falls back to the stored cursor when
 * the current wallpaper is not on the list.
 * @param {{ ids: readonly string[], order: string, cursor: number, currentId: string | null, random?: () => number }} input
 * @returns {{ id: string, cursor: number } | null} the pick and the next cursor, or null for an empty list.
 */
export function pickNext({ ids, order, cursor, currentId, random = Math.random }) {
  if (!Array.isArray(ids) || ids.length === 0) return null
  const count = ids.length
  const currentIndex = typeof currentId === 'string' ? ids.indexOf(currentId) : -1
  const safeCursor = Number.isInteger(cursor) && cursor >= 0 ? cursor : 0
  if (order === 'sequential') {
    const index = currentIndex >= 0 ? (currentIndex + 1) % count : safeCursor % count
    return { id: ids[index], cursor: (index + 1) % count }
  }
  if (count === 1) return { id: ids[0], cursor: 0 }
  const roll = Math.min(0.999999, Math.max(0, random()))
  let index = Math.floor(roll * count)
  if (index === currentIndex) {
    const offset = 1 + Math.floor(Math.min(0.999999, Math.max(0, random())) * (count - 1))
    index = (currentIndex + offset) % count
  }
  return { id: ids[index], cursor: (index + 1) % count }
}
