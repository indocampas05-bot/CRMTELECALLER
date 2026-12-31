// The API's upload order is authoritative. Never sort by name, mobile or status.
export async function readOrderedLeadQueue(fetchPage, isCurrent = () => true) {
  const content = [], seen = new Set();
  let expected;
  for (let page = 0; ; page++) {
    const result = await fetchPage(page);
    if (!isCurrent()) return null;
    if (!Array.isArray(result?.content) || !Number.isInteger(result.totalPages) ||
        !Number.isInteger(result.totalElements) || result.totalPages < 0 || result.totalElements < 0) {
      throw new Error('Invalid lead page');
    }
    if (expected === undefined) expected = result.totalElements;
    if (result.totalElements !== expected) throw new Error('Lead list changed while loading; please refresh');
    for (const row of result.content) {
      // Use the row identity, not phone number or school name: repeated entries are valid.
      const id = row.id || row.leadId;
      if (!id || seen.has(id)) throw new Error('Lead list changed while loading; please refresh');
      seen.add(id);
      content.push(row);
    }
    if (result.last || page + 1 >= result.totalPages || result.content.length === 0) break;
  }
  if (content.length !== expected) throw new Error('Lead list changed while loading; please refresh');
  return content;
}
