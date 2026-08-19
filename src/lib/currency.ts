// toLocaleString('fr-FR') groups thousands with a narrow no-break space ( ), which reads
// as invisible/copy-paste-hostile in most contexts — normalize it to a regular space instead.
const NARROW_NO_BREAK_SPACE_PATTERN = / /g

// FCFA has no minor unit — amounts are whole numbers, grouped with the French thousands
// separator to match klnda-spec.md's pricing convention (tarif en FCFA, section 8.1).
export function formatFcfa(amount: number): string {
  return `${amount.toLocaleString('fr-FR').replace(NARROW_NO_BREAK_SPACE_PATTERN, ' ')} FCFA`
}
