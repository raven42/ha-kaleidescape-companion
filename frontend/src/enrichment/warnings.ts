/** Explain the same provider conflict in Library and metadata views. */
export function conflictDescription(reasons: readonly string[] = []) {
  const labels: Record<string, string> = {
    tmdb_not_found: "No match found on the last check",
    store_not_found: "No match found on the last check",
    tmdb_ambiguous: "Multiple possible matches found",
    store_ambiguous: "Multiple possible matches found",
    store_search_truncated: "Search results were incomplete",
    store_missing_library_credits: "Library credits are missing for matching",
    store_credit_mismatch: "Credits do not match the Library movie",
    provider_identity_mismatch: "The provider match changed identity",
    invalid_store_link: "The saved Store link is invalid",
    missing_year: "The movie year is missing for matching",
  };
  const explanations = [
    ...new Set(reasons.map((reason) => labels[reason]).filter(Boolean)),
  ];
  return explanations.length ? explanations.join("; ") : "Match needs review";
}
