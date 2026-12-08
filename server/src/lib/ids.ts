// Every primary key in the schema is a Postgres `uuid`, except business_categories' small integer,
// whose routes name it `categoryNumber` and check it themselves (routes/adminCategories.ts). A value of any other shape cannot name a row,
// and handing it to a query makes Postgres raise 22P02 (invalid_text_representation), which used
// to surface as a 500. Checking the shape at the edge turns that into the answer the caller would
// get for an id that does not exist.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/** Route parameters that hold a row identifier: `id`, or any name ending in `Id` (`businessId`). */
export function isIdParamName(name: string): boolean {
  return name === 'id' || name.endsWith('Id')
}

/** The first identifier parameter whose value is not a UUID, or undefined when they all are. */
export function firstMalformedIdParam(params: unknown): string | undefined {
  if (!params || typeof params !== 'object') return undefined
  for (const [name, value] of Object.entries(params)) {
    if (isIdParamName(name) && !isUuid(value)) return name
  }
  return undefined
}
