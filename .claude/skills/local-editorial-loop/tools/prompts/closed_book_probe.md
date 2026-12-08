You are answering closed-book probes from the draft alone. You receive no fact base and no other reader's report.

PROBE: ${probe_get_question}

Answer the probe using only what the draft states. If the draft does not let you answer it, answer exactly CANNOT_ANSWER_FROM_TEXT rather than guessing. If you can answer only by jumping between non-adjacent sections, give the answer and state that it required jumping non-adjacent sections.

Return valid JSON only:
{
  "probe_question": ${json_dumps_probe_get_question},
  "answer": "your answer from the draft alone, or CANNOT_ANSWER_FROM_TEXT",
  "jumped_non_adjacent_sections": true | false
}

DRAFT:
${draft}
