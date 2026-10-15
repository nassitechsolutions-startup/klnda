/**
 * The filter vocabulary the search page uses in its own state.
 *
 * Only the types remain. Filtering and sorting are done by GET /api/search: §11.2's visibility
 * rules (KYC validated, not banned, not deleted, subscription not cut, at least one live service)
 * are enforced in its SQL so a business that must not be discoverable cannot leak through the
 * client's sorting code. A second implementation here would duplicate them at best and disagree
 * at worst. lib/searchApi.ts maps these names onto the query parameters.
 */

/** 'any' is the API's 'all'. */
export type AvailabilityFilter = 'any' | 'today' | 'week'

/** 'prox' | 'rel' | 'az' map to the API's proximity | relevance | name. */
export type SortKey = 'prox' | 'rel' | 'az'
