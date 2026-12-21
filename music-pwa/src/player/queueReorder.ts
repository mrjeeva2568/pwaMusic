export function reorderQueue<T>(
  items: T[],
  fromIndex: number,
  toIndex: number,
  currentIndex: number | null,
): { items: T[]; currentIndex: number | null } {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return { items, currentIndex }
  }

  const next = [...items]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved)

  let nextCurrent = currentIndex
  if (currentIndex !== null) {
    if (currentIndex === fromIndex) {
      nextCurrent = toIndex
    } else if (fromIndex < currentIndex && toIndex >= currentIndex) {
      nextCurrent = currentIndex - 1
    } else if (fromIndex > currentIndex && toIndex <= currentIndex) {
      nextCurrent = currentIndex + 1
    }
  }

  return { items: next, currentIndex: nextCurrent }
}
