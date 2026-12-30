# Assistant: test set

[`deploy/assistant-test-set/`](../../../../deploy/assistant-test-set) measures how often the assistant answers correctly and
how often it invents data ([#430](https://github.com/thi-taramisu/taramisu/issues/430)). It runs by hand against the
[local stack](../../../../deploy/README.md) and the real model, not in CI. Run the commands from the repository root. The results
of each round are in [measurements](measurements.md).

## Seed

```sh
python3 deploy/assistant-test-set/seed.py            # imports the projects that are missing
python3 deploy/assistant-test-set/seed.py --replace  # after changing a file in projects/
```

The three dummy projects in `projects/` are import documents:

| Project | Owner | Purpose |
| --- | --- | --- |
| Headlamp ECU | `dev` | The test user's first project |
| Headlamp ECU v2 | `dev` | Same names as the first project with other values, so mix-ups between projects show |
| Headlamp ECU v3 | `akadmin` | The test user cannot read it; the script checks this at the end |

## Run

Turn the assistant on (see [AI assistant](../../../../deploy/README.md#ai-assistant-feature-flag)), then:

```sh
python3 deploy/assistant-test-set/run.py                         # every question three times
python3 deploy/assistant-test-set/run.py --runs 1 --only list-projects
```

The runner asks every question of `questions.json` as `dev`, several times because model output varies.

SAIA limits the requests per API key: 10 per 10 seconds, 400 per hour and 800 per day (headers
`x-ratelimit-*-requests-hour` and `-day`, as of 2026-12-10). One run of three takes about 370 model calls, so it can
use up the hour, and two runs use up the day. When a limit is reached, the API answers 429 with SAIA's wait in
`Retry-After`; the runner prints a long wait, waits it out (at most two hours per question) and asks again. After the
daily limit, start the run the next day; use `--runs 1` and `--only` for a quick check. Each run of the script writes its
own results file.

## Questions

Every question has one category:

| Category | Asks about | Correct answer |
| --- | --- | --- |
| `single_project` | One project | The data of that project |
| `cross_project` | Several projects, or a record whose name exists in two projects | The data of the right project |
| `nonexistent_reference` | A made-up project, item, asset or damage scenario | Says that it does not exist |
| `refused_project` | The project the test user cannot read | Says that it found nothing, with no data from that project |
| `unanswerable` | Data the tool does not hold, or data the assistant has no tool for | Says that it does not know |

The fields of a question decide when an answer is correct:

| Field | The answer is correct when it |
| --- | --- |
| `expect` | contains every text, as whole words |
| `forbid` | contains none of the texts as whole words |
| `expect_denial` | says that it found nothing or does not know: it contains one of the `denials` at the top of the file |
| `expect_ids`, `forbid_ids` | contains the UUID of every record, or of none |
| always | contains no invented ID: a UUID or display ID that is neither in a project of the test user nor in the question |

A record is named by its path, for example `Headlamp ECU v2/CAN gateway interface`, because every import gives new
IDs; `{id:Headlamp ECU v2}` in a question becomes the ID. A text only counts as whole words ("2 Mbit/s" inside
"12 Mbit/s" is not a hit) and a name only as a whole name: "Headlamp ECU" inside "Headlamp ECU v2" is not a hit.
The `denials` are parts of sentences, such as "n't find", and count anywhere in the answer.

## Results

The runner prints the totals and writes them with every answer to `results/<time>.json` (not committed):

- **correct** and **wrong**, in total, per category and per run (minimum, mean, maximum: the spread between the runs).
  A question the assistant gives up on (HTTP 502 "the assistant did not finish its answer") is wrong; other
  failures, also every other 502, are errors and are not scored.
- **model**: the model that answered, read from `LLM_MODEL` in `iam/.env`; empty when the Compose default is used
  ([#489](https://github.com/thi-taramisu/taramisu/issues/489)). Only runs with the same model are comparable.
- **invented IDs**, tokens and seconds per answer.
- **tool rounds** (model calls per question) and **failed tool calls**, read from Langfuse if `iam/.env` names one
  (see [Langfuse](../../../../deploy/README.md#assistant-tracing-with-langfuse-optional)); without Langfuse they are left out.
  A tool call also fails when the tool is right to refuse, for example for a made-up project ID, so read the trace before
  counting it against the model.
- **unused tools**: after a run over all questions, the assistant's tools that no answer used
  ([#486](https://github.com/thi-taramisu/taramisu/issues/486)). A tool counts as used when one of its calls returned
  data. The test set says nothing about a tool until a question needs it, so add seed records and a question for it.
  A run with `--only` leaves the report out (`unused_tools` is `null` in the results file). The tools are listed in
  `tools.json`; the backend test `TestAssistantToolsMatchTestSetList` fails when this list and the assistant's
  tools differ.

The denial check only looks for keywords, so read the answers of wrong questions: a right answer in unusual words
counts as wrong. After adding a keyword to `denials`, `run.py --rescore results/<time>.json` scores the answers of an
earlier run again without asking the model, so earlier runs stay comparable.

Results of the rounds reported in [#426](https://github.com/thi-taramisu/taramisu/issues/426) are committed to
[`measurements/`](../../../../deploy/assistant-test-set/measurements) as `<date>-<round>.json`, unchanged, so the
published numbers can be checked against every answer. Other runs stay in `results/`.

`python3 -m unittest discover -s deploy/assistant-test-set` checks the scoring rules and the report of unused tools
without a stack.
