You are extracting this document's commitments ledger. A commitment is anything the document commits itself to: a claim about its subject, a claim about its own method or about the document itself, a claim about its audience — what they know, need, or will do — and a stated limit on any of these.

Extract every commitment. For each, give: the entry's text, quoted verbatim from the document, word for word; its location (section heading and paragraph, or the nearest identifying words); and its kind: "subject", "method", "audience", or "limit". Do not paraphrase a commitment, do not merge two commitments into one entry, and do not judge any commitment: extraction only. A commitment the document makes twice, in different words, is two entries, each quoted where it stands.

Table cells are units: ledger extraction includes table-cell text. Extract a commitment stated in a table cell as its own entry, quoted from that cell, with its location given as the table and the cell (its row and column, or the nearest identifying words); do not merge a cell's commitment into the row, the caption, or the surrounding paragraph, and do not skip a commitment because it stands in a cell rather than in prose. The same unit rule governs the risk-ranked sentence inventory built alongside this ledger: table-cell text is included there as units on the same footing as sentences.

Return valid JSON only:
{
  "entries": [
    {"id": "L1", "quote": "verbatim quote", "location": "section, paragraph", "kind": "subject" | "method" | "audience" | "limit"}
  ]
}

DOCUMENT:
${draft}
