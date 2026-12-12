# Assistant: measurements

Results of the [test set](test-set.md), one section per round of the roadmap in
[#426](https://github.com/thi-taramisu/taramisu/issues/426). Every round is measured before the next one starts and compared
with the baseline. The base model is Gemma 4 26B ([#489](https://github.com/thi-taramisu/taramisu/issues/489)). The rounds
below were measured with `qwen3.6-35b-a3b` and are repeated with Gemma as a new baseline.

## Reading the numbers

- Model output varies, so every question is asked several times. A difference between two rounds only counts when it is larger
  than the spread between the runs of one round.
- An answer is wrong when the assistant uses up its model calls without answering (HTTP 502). Answers that fail for another
  reason (HTTP 429, 503, 504) are not scored.
- The denial check looks for keywords. The answers of wrong questions were read; "after reading" counts a right answer in
  unusual words as correct.
- Record IDs are new with every seed. The ID copy error below depends on one ID, so part of each result is chance.

## Baseline: cross-project assistant

State of [#411](https://github.com/thi-taramisu/taramisu/issues/411), measured on 2026-12-06: 20 questions, 5 runs, at most
5 model calls per question.

| | |
| --- | --- |
| Model | `qwen3.6-35b-a3b` on SAIA |
| Correct | 91 of 98 (17 to 19 of 20 per run) |
| Wrong | 7, all without an answer (HTTP 502) |
| Not scored | 2 (HTTP 504 from the proxy after 60 s) |
| Invented IDs | 0 |
| Model calls per question | 2 to 5, mean 3 |
| Failed tool calls | 31 in 17 questions |
| Tokens per answer | mean 3,400 in, 700 out |

By category: single project 30/30, cross-project 23/25, nonexistent reference 12/14, refused project 15/15, unanswerable 11/14.

What the traces show:

- **ID copy error.** In 6 of the 7 unanswered questions the model copies one project ID wrongly (`…dcec582706` instead of
  `…dcec58272706`). The shape check rejects it, the model sends the same ID again and runs out of model calls. This is 22 of
  the 31 failed tool calls.
- In the 7th, the model reads four projects one per call and runs out of calls without a failed tool call.
- The other 9 failed tool calls are intended: 404 for a made-up project ID and for the project the user cannot read.

## Read tools down to damage scenarios

State of [#431](https://github.com/thi-taramisu/taramisu/issues/431), measured on 2026-12-08: 35 questions (the 20 of the
baseline and 15 new ones about assets, cybersecurity properties and damage scenarios), 3 runs, at most 10 model calls per
question.

| Run | All 35 | The 20 baseline questions | The 15 new questions |
| --- | --- | --- | --- |
| 1 | 32 | 19 | 13 |
| 2 | 29 | 17 | 12 |
| 3 | 28 | 17 | 11 |
| Total | 89 of 105 | 53 of 60 | 36 of 45 |

After reading: 91 of 105, and 55 of 60 for the baseline questions.

| | |
| --- | --- |
| Model | `qwen3.6-35b-a3b` on SAIA |
| Wrong | 16, of these 8 without an answer (HTTP 502) |
| Invented IDs | 0 |
| Model calls per question | 2 to 10, mean 4.2 |
| Failed tool calls | 72 in 15 answers |
| Tokens per answer | mean 8,600 in, 950 out |

By category: single project 30/33, cross-project 21/24, nonexistent reference 17/18, refused project 13/15, unanswerable 8/15.

Causes of the 16 wrong answers:

| Cause | Count | Questions |
| --- | --- | --- |
| ID copy error, no answer | 8 | `glare-safety-v1` (3 of 3), `can-environment-compare` (3 of 3), `asset-responsible` (2 of 3) |
| Damage scenarios given as threat scenarios | 3 | `threat-scenarios-v1` (3 of 3) |
| Right answer that the denial check missed | 2 | `start-of-production` |
| Single wrong answers | 3 | `refused-v3-compare`, `item-of-other-project`, `refused-v3-by-name` |

What the answers and traces show:

- **The new tools read correctly.** Of the 15 new questions, only two were answered wrongly without the ID copy error:
  `threat-scenarios-v1` (3 of 3) and `item-of-other-project` (1 of 3).
- **The ID copy error is half of the wrong answers.** It is the same ID as in the baseline. More model calls do not help: the
  model sends the same wrong ID up to nine times. The tool error does not say what is wrong with the value.
- **Threat scenarios.** The assistant has no tool for them and answers with the item's damage scenarios instead of saying so.
- **Silent substitution.** Asked to compare "Headlamp ECU v2" with the project it cannot read, the assistant once compared it
  with the user's other project and did not say so.
- **Baseline questions.** 55 of 60 after reading against 91 of 98 in the baseline; the difference is within the spread
  between runs.
- **Limit of model calls.** In a trial on 2026-12-07 with the limit of 5, three of the new questions failed only because of
  the depth of the tree: they need 6 to 8 model calls. The limit is therefore 10.

The scoring rules changed slightly since the baseline (one more denial keyword, and `threat-scenarios-v1` forbids the titles
of the item's damage scenarios). Scored with these rules, the baseline is still 91 of 98.
