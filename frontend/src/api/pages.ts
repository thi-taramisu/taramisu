/** Page size for list routes; the backend answers at most 100 entries per request (50 without a limit). */
export const PAGE_SIZE = 100

/** Reads a paged list route until a page is not full. `page` gets the query of the next page. */
export async function readAllPages<T>(
  page: (query: { limit: number; offset: number }) => Promise<T[] | null | undefined>,
): Promise<T[]> {
  const all: T[] = []
  for (;;) {
    const entries = (await page({ limit: PAGE_SIZE, offset: all.length })) ?? []
    all.push(...entries)
    if (entries.length < PAGE_SIZE) return all
  }
}
