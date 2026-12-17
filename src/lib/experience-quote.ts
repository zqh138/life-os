/** Match one contiguous original quote, never scattered words or chart numbers. */
export function quoteSpanIndices(texts: string[], quote: string): number[] {
  const normalize = (value: string) => value.replace(/\s/g, "").toLowerCase();
  const wanted = normalize(quote);
  if (!wanted) return [];
  const parts = texts.map(normalize);
  const start = parts.join("").indexOf(wanted);
  if (start < 0) return [];
  const end = start + wanted.length;
  let offset = 0;
  return parts.flatMap((part, index) => {
    const next = offset + part.length;
    const matched = part.length > 0 && offset < end && next > start;
    offset = next;
    return matched ? [index] : [];
  });
}
