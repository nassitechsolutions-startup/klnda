import { entitledSql } from './entitlement.js'
import { effectiveKycStatusSql } from './suspension.js'

/**
 * The conditions under which a business is shown to the public (spec §11.2): not deleted, not
 * banned, its file approved (a timed suspension past its end is over), an entitlement read from
 * the dates, and at least one active service. Written once, for the search and for the counts on
 * the landing page's category cards, so the two never disagree about what "shown" means.
 *
 * `business` is the alias of businesses; `subscription` the alias of a LEFT JOIN on subscriptions.
 */
export function publiclyVisibleSql(business: string, subscription: string): string {
  return `${business}.deleted_at IS NULL
    AND ${business}.banned_at IS NULL
    AND ${effectiveKycStatusSql(business)} = 'VALIDE'
    AND ${entitledSql(subscription)}
    AND EXISTS (SELECT 1 FROM services s WHERE s.business_id = ${business}.id AND s.archived_at IS NULL)`
}
