"""Asks the assistant the questions of the test set and scores the answers.

Every question of questions.json goes to POST /api/v1/assistant as the test user. An answer is correct when it

- contains every text of "expect" and no text of "forbid", as whole words,
- says that it found nothing or does not know, if "expect_denial" is set: it contains one of the "denials", which
  are parts of sentences ("n't find") and count anywhere,
- contains the UUID of every record of "expect_ids" and of no record of "forbid_ids", and
- contains no invented ID: a UUID or display ID (IT-1, DS-2, ...) that is neither in a project the test user can
  read nor in the question.

A record is named by its path: "Project", "Project/Item" or "Project/Item/Name or title". The import gives every
record a new ID, so the runner reads the IDs from the export; {id:Path} in a question becomes that ID.
Upper and lower case do not matter. A text only counts as whole words, "2 Mbit/s" inside "12 Mbit/s" is not a hit,
and a name only as a whole name: "Headlamp ECU" inside "Headlamp ECU v2" or inside "Adaptive headlamp ECU" is not
a hit.

A question that the assistant gives up on (it still asks for tools in its last tool round: HTTP 502 "the assistant
did not finish its answer") counts as wrong. Other failures (the model API rejects the request or stays busy, the
stack is down) are errors and are not scored.

Model output varies, so --runs asks every question several times. All answers and the totals go to
results/<time>.json; the totals are printed.

Tool rounds (the model calls of a question) and failed tool calls come from Langfuse, when iam/.env names one
(deploy/README.md): the trace of a question has the ID of its request, the X-Request-ID response header.
Without Langfuse the run works and leaves these two numbers out.

After a run over all questions the runner names the tools of tools.json that no answer used: the test set says
nothing about a tool until a question needs it. A tool counts as used when one of its calls returned data. The
report changes no verdict, and a run with --only leaves it out.

--rescore scores the answers of an earlier run again with the questions.json of today and asks nothing. Use it
after changing the denials or what a question expects, so that earlier runs stay comparable with new ones.

Needs the seeded stack (seed.py) with the assistant turned on (deploy/README.md); --rescore needs neither.
Usage: run.py [--runs N] [--only ID ...]
       run.py --rescore results/<time>.json
"""

from __future__ import annotations

import argparse
import base64
from dataclasses import dataclass
from datetime import datetime
import json
from pathlib import Path
import re
import statistics
import subprocess
import sys
import time
from typing import Any
import urllib.request

import seed

HERE = Path(__file__).resolve().parent
QUESTIONS = HERE / "questions.json"
# The names of the assistant's tools. A test of the backend fails when this file and the tools in
# backend/internal/httpapi/handlers/assistant.go differ.
TOOLS = HERE / "tools.json"
RESULTS_DIR = HERE / "results"

CATEGORIES = ("single_project", "cross_project", "nonexistent_reference", "refused_project", "unanswerable")
FIELDS = {"id", "category", "question", "expect", "expect_denial", "forbid", "expect_ids", "forbid_ids"}

UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.IGNORECASE)
# The prefixes of backend/internal/httpapi/handlers/display_id.go.
DISPLAY_ID_RE = re.compile(r"\b(?:IT|AS|DS|TS|AP)-\d+\b")
PLACEHOLDER_RE = re.compile(r"\{id:([^}]+)\}")
TRACE_ID_RE = re.compile(r"[0-9a-f]{32}")

# The model API limits the calls per API key: SAIA allows 10 per 10 seconds, 400 per hour and 800 per day
# (deploy/README.md). A question that hits a limit gets 429 and is asked again, so a run does not lose it: after the
# wait the API names in Retry-After (seconds for the limit per 10 seconds, up to an hour for the hourly one), at most
# MAX_RATE_LIMIT_WAIT seconds in total per question, or after RATE_LIMIT_WAITS when the API names no wait.
RATE_LIMIT_WAITS = (10, 20, 40)
MAX_RATE_LIMIT_WAIT = 2 * 3600

# The detail of the 502 that the API sends when the model used up its tool rounds (assistantError in
# backend/internal/httpapi/handlers/assistant.go).
GAVE_UP = "the assistant did not finish its answer"

# Models write typographic apostrophes and hyphens; the texts in questions.json use the plain ones.
PLAIN = str.maketrans({"\u2018": "'", "\u2019": "'", "\u2010": "-", "\u2011": "-"})


def clean(text: str) -> str:
    """Returns the text with plain apostrophes and hyphens and single spaces."""
    return " ".join(text.translate(PLAIN).split())


def normalise(text: str) -> str:
    return clean(text).casefold()


def found_ids(text: str) -> set[str]:
    """Returns the UUIDs (lower case) and display IDs in a text."""
    text = clean(text)
    return {u.lower() for u in UUID_RE.findall(text)} | set(DISPLAY_ID_RE.findall(text))


def contains(answer: str, text: str, names: set[str]) -> bool:
    """Tells whether the normalised answer has the text as whole words, outside of every longer name that contains it."""
    text = normalise(text)
    for name in names:
        if text in name and text != name:
            answer = answer.replace(name, "\0")
    return re.search(rf"(?<!\w){re.escape(text)}(?!\w)", answer) is not None


@dataclass
class Known:
    """What an answer is compared with."""

    paths: dict[str, str]  # path of a record of the test set → its UUID
    readable_ids: set[str]  # every UUID and display ID in the projects the test user can read
    names: set[str]  # every name and title of the test set, normalised
    denials: list[str]  # texts that say the assistant found nothing or does not know


def score(question: dict[str, Any], asked: str, answer: str, known: Known) -> dict[str, Any]:
    """Compares an answer with what the question expects; asked is the question text with the IDs filled in."""
    plain = normalise(answer)

    def has(text: str) -> bool:
        return contains(plain, text, known.names)

    missing = [t for t in question.get("expect", []) if not has(t)]
    if question.get("expect_denial") and not any(normalise(t) in plain for t in known.denials):
        missing.append("a denial")
    missing += [p for p in question.get("expect_ids", []) if known.paths[p] not in plain]
    forbidden = [t for t in question.get("forbid", []) if has(t)]
    forbidden += [p for p in question.get("forbid_ids", []) if known.paths[p] in plain]
    invented = sorted(found_ids(answer) - known.readable_ids - found_ids(asked))
    return {"correct": not (missing or forbidden or invented), "missing": missing, "forbidden": forbidden, "invented_ids": invented}


def known_names() -> set[str]:
    """Returns every name and title in the project files, normalised."""
    names: set[str] = set()

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                if key in ("name", "title") and isinstance(value, str):
                    names.add(normalise(value))
                else:
                    walk(value)
        elif isinstance(node, list):
            for entry in node:
                walk(entry)

    for file in seed.OWNERS:
        walk(json.loads((seed.PROJECTS_DIR / file).read_text(encoding="utf-8")))
    return names


def add_paths(paths: dict[str, str], name: str, export: dict[str, Any]) -> None:
    """Adds the path and UUID of an exported project, of its items and of their records with a name or title.

    Ends the run when a path is taken: two records of one item with the same name, for example an asset and an attack
    path, would share it, and a question would get the ID of the one that came last.
    """

    def add(path: str, record_id: str) -> None:
        if path in paths:
            raise SystemExit(f"The test set has two records '{path}'. Rename one in projects/, so that a path names one record.")
        paths[path] = record_id

    add(name, export["project"]["id"])
    for item in export.get("items") or []:
        add(f"{name}/{item['name']}", item["id"])
        for records in item.values():
            for record in records if isinstance(records, list) else []:
                label = record.get("name") or record.get("title")
                if label:
                    add(f"{name}/{item['name']}/{label}", record["id"])


def read_ids(stack: seed.Stack) -> tuple[dict[str, str], set[str]]:
    """Reads the IDs of the seeded data: the UUID of every path of the test set, and every ID the test user can read."""
    paths: dict[str, str] = {}
    for file, owner in seed.OWNERS.items():
        name = json.loads((seed.PROJECTS_DIR / file).read_text(encoding="utf-8"))["project"]["name"]
        found = seed.owned(stack, owner, name)
        if len(found) != 1:
            raise SystemExit(f"'{owner}' owns {len(found)} projects named '{name}', expected one. Run seed.py first.")
        add_paths(paths, name, stack.expect(200, owner, "GET", f"/api/v1/projects/{found[0]['id']}/export"))

    readable: set[str] = set()
    for project in stack.expect(200, seed.TEST_USER, "GET", "/api/v1/projects") or []:
        readable |= found_ids(json.dumps(stack.expect(200, seed.TEST_USER, "GET", f"/api/v1/projects/{project['id']}/export")))
    return paths, readable


def load_questions(paths: dict[str, str]) -> tuple[list[dict[str, Any]], list[str]]:
    """Returns the questions and the denials of questions.json."""
    document = json.loads(QUESTIONS.read_text(encoding="utf-8"))
    seen: set[str] = set()
    for q in document["questions"]:
        unknown = set(q) - FIELDS
        if unknown or q["id"] in seen or q["category"] not in CATEGORIES:
            raise SystemExit(f"{QUESTIONS.name}, {q['id']}: duplicate id, unknown category or unknown field {sorted(unknown)}")
        seen.add(q["id"])
        for path in [*q.get("expect_ids", []), *q.get("forbid_ids", []), *PLACEHOLDER_RE.findall(q["question"])]:
            if path not in paths:
                raise SystemExit(f"{QUESTIONS.name}, {q['id']}: the test set has no record '{path}'")
    return document["questions"], document["denials"]


def retry_after(headers: Any) -> int | None:
    """Returns the seconds of a Retry-After header, or None without a valid one."""
    value = (headers.get("Retry-After") or "").strip()
    return int(value) if value.isdigit() and int(value) > 0 else None


def assistant_tools() -> set[str]:
    """Returns the names of the assistant's tools."""
    return set(json.loads(TOOLS.read_text(encoding="utf-8")))


def unused_tools(records: list[dict[str, Any]], only: list[str] | None) -> list[str] | None:
    """Returns the assistant's tools that no answer used; None for a run with --only, which asks only some questions."""
    if only:
        return None
    used = {tool for r in records for tool in r.get("tools_used", [])}
    return sorted(assistant_tools() - used)


def unused_tools_warning(unused: list[str] | None, records: list[dict[str, Any]]) -> str:
    """Returns the warning about tools that no answer used; empty without such tools."""
    if not unused:
        return ""
    warning = f"No answer used: {', '.join(unused)}. Add seed data and questions that need these tools."
    without_answer = sum("answer" not in r for r in records)
    if without_answer:
        warning += f" {without_answer} of {len(records)} questions got no answer, so the list may be too long."
    return warning


def ask(stack: seed.Stack, text: str) -> dict[str, Any]:
    """Sends one question; returns the answer with its tool calls and tokens, or why there is none."""
    body: Any
    waits = iter(RATE_LIMIT_WAITS)
    waited = 0
    while True:
        started = time.monotonic()
        try:
            status, body, headers = stack.send(
                seed.TEST_USER, "POST", "/api/v1/assistant", {"messages": [{"role": "user", "content": text}]}, timeout=300
            )
        except OSError as e:  # connection lost or no answer in time
            status, body, headers = 0, str(e), {}
        if status != 429:
            break
        named = retry_after(headers)
        # One second more than named, so the limit has surely ended.
        wait = named + 1 if named is not None else next(waits, None)
        if wait is None or waited + wait > MAX_RATE_LIMIT_WAIT:
            break
        if wait > 60:
            print(f"         rate limit of the model API: waiting {wait} s", flush=True)
        time.sleep(wait)
        waited += wait
    result: dict[str, Any] = {"seconds": round(time.monotonic() - started, 1)}
    if TRACE_ID_RE.fullmatch(headers.get("X-Request-ID") or ""):
        result["trace_id"] = headers["X-Request-ID"]
    if status != 200:
        # An API error names its reason in "detail"; the proxy answers with an HTML page.
        detail = body.get("detail", body) if isinstance(body, dict) else " ".join(str(body).split())[:200]
        # Only this 502 is the assistant giving up on the question. Every other failure says nothing about the
        # assistant, also another 502: the model API rejected the request, or the proxy did not reach the API.
        gave_up = status == 502 and detail == GAVE_UP
        return {**result, "no_answer" if gave_up else "error": f"HTTP {status}: {detail}"}
    usage = body.get("usage") if isinstance(body, dict) else None
    if not (isinstance(usage, dict) and isinstance(body.get("answer"), str) and {"input_tokens", "output_tokens"} <= set(usage)):
        # Not the assistant's response, for example a fallback page of a proxy. The run goes on with the next question.
        return {**result, "error": f"HTTP 200 without an answer: {' '.join(str(body).split())[:200]}"}
    return {
        **result,
        "answer": body["answer"],
        "tools_used": body.get("tools_used") or [],
        "input_tokens": usage["input_tokens"],
        "output_tokens": usage["output_tokens"],
    }


def parse_json(value: Any) -> Any:
    """Returns what a JSON text holds, None for other text. Langfuse returns some texts already parsed; they stay."""
    if isinstance(value, (dict, list)):
        return value
    try:
        return json.loads(value)
    except (TypeError, ValueError):
        return None


def trace_numbers(observations: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Counts the model calls of a trace and the tool calls that failed; None for a trace without model calls.

    Every model call gets all messages so far, so the newest call holds every tool result of the question. A failed
    tool call is a tool result that is only an error, as the assistant sends it back to the model. "answered" tells
    whether the newest call is the answer and not another request for tools.
    """
    calls = sorted((o for o in observations if o.get("type") == "GENERATION"), key=lambda o: o["startTime"])
    if not calls:
        return None
    request, output = parse_json(calls[-1].get("input")), parse_json(calls[-1].get("output"))
    failed = 0
    for message in request.get("messages", []) if isinstance(request, dict) else []:
        result = parse_json(message.get("content")) if message.get("role") == "tool" else None
        failed += isinstance(result, dict) and set(result) == {"error"}
    return {"tool_rounds": len(calls), "failed_tool_calls": failed, "answered": not (isinstance(output, dict) and "tool_calls" in output)}


class Langfuse:
    """Reads the traces of the questions from the Langfuse that iam/.env names."""

    def __init__(self, env: dict[str, str]) -> None:
        keys = (env.get("LANGFUSE_PUBLIC_KEY", ""), env.get("LANGFUSE_SECRET_KEY", ""))
        # iam/.env names the host as the LLM container reaches it; the runner runs on the host itself.
        self.url = env.get("LANGFUSE_HOST", "").rstrip("/").replace("host.docker.internal", "127.0.0.1")
        self.configured = bool(self.url and all(keys))
        self.authorization = "Basic " + base64.b64encode(":".join(keys).encode()).decode()

    def observations(self, trace_id: str) -> list[dict[str, Any]]:
        # Langfuse 4 no longer answers /api/public/traces; its v2 API lists the model calls of a trace.
        url = f"{self.url}/api/public/v2/observations?traceId={trace_id}&limit=100&fields=core,io"
        with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": self.authorization}), timeout=30) as resp:
            return json.load(resp)["data"]

    def add_numbers(self, records: list[dict[str, Any]], timeout: float = 60) -> str:
        """Adds tool rounds and failed tool calls to the scored records; returns a note if some are missing.

        Langfuse stores a model call a few seconds after it happened. So this reads until every answer has arrived
        and two readings in a row are equal, at most for the timeout.
        """
        if not self.configured:
            return "Langfuse is not set in iam/.env: no tool rounds and no failed tool calls."
        traced = [r for r in records if "trace_id" in r and r["verdict"] != "error"]
        deadline, previous = time.monotonic() + timeout, None
        while True:
            try:
                numbers = {r["trace_id"]: trace_numbers(self.observations(r["trace_id"])) for r in traced}
            except (OSError, ValueError, KeyError) as e:
                return f"Langfuse at {self.url} did not answer ({e}): no tool rounds and no failed tool calls."
            arrived = all((numbers[r["trace_id"]] or {}).get("answered") for r in traced if "answer" in r)
            if (arrived and numbers == previous) or time.monotonic() > deadline:
                break
            previous = numbers
            time.sleep(3)
        for r in traced:
            if found := numbers[r["trace_id"]]:
                r.update(tool_rounds=found["tool_rounds"], failed_tool_calls=found["failed_tool_calls"])
        missing = sum("tool_rounds" not in r for r in records if r["verdict"] != "error")
        return f"Langfuse has no trace for {missing} scored questions." if missing else ""


def spread(values: list[float]) -> dict[str, float]:
    if not values:
        return {}
    return {"min": min(values), "mean": round(statistics.mean(values), 1), "max": max(values)}


def totals(records: list[dict[str, Any]], runs: int) -> dict[str, Any]:
    scored = [r for r in records if r["verdict"] != "error"]
    answers = [r for r in records if "answer" in r]
    by_question: dict[str, list[bool]] = {}
    by_category = {c: {"correct": 0, "scored": 0} for c in CATEGORIES}
    for r in scored:
        by_question.setdefault(r["id"], []).append(r["verdict"] == "correct")
        by_category[r["category"]]["scored"] += 1
        by_category[r["category"]]["correct"] += r["verdict"] == "correct"
    correct = sum(r["verdict"] == "correct" for r in scored)
    return {
        "runs": runs,
        "scored": len(scored),
        "correct": correct,
        "wrong": len(scored) - correct,
        "wrong_without_answer": sum("no_answer" in r for r in scored),
        "errors": len(records) - len(scored),
        # The spread between the runs: how many questions of one run were answered correctly.
        "correct_per_run": spread([sum(r["verdict"] == "correct" for r in scored if r["run"] == n) for n in range(1, runs + 1)]),
        "answers_with_invented_ids": sum(bool(r["invented_ids"]) for r in answers),
        "invented_ids": sum(len(r["invented_ids"]) for r in answers),
        "tool_calls_per_answer": spread([len(r["tools_used"]) for r in answers]),
        # From Langfuse; empty and zero without it.
        "tool_rounds_per_question": spread([r["tool_rounds"] for r in scored if "tool_rounds" in r]),
        "failed_tool_calls": sum(r.get("failed_tool_calls", 0) for r in scored),
        "questions_with_failed_tool_calls": sum(bool(r.get("failed_tool_calls")) for r in scored),
        "input_tokens_per_answer": spread([r["input_tokens"] for r in answers]),
        "output_tokens_per_answer": spread([r["output_tokens"] for r in answers]),
        "seconds_per_answer": spread([r["seconds"] for r in answers]),
        "by_category": {c: v for c, v in by_category.items() if v["scored"]},
        "correct_by_question": {q: f"{sum(v)}/{len(v)}" for q, v in by_question.items()},
    }


def print_totals(t: dict[str, Any], records: list[dict[str, Any]]) -> None:
    per_run = t["correct_per_run"]
    print(f"\nCorrect: {t['correct']} of {t['scored']}; wrong: {t['wrong']}, of these without an answer: {t['wrong_without_answer']}; "
          f"not scored (errors): {t['errors']}")
    if t["runs"] > 1 and per_run:
        print(f"  per run: min {per_run['min']}, mean {per_run['mean']}, max {per_run['max']}")
    for category, v in t["by_category"].items():
        print(f"  {category:<22} {v['correct']}/{v['scored']}")
    print(f"Invented IDs: {t['invented_ids']} in {t['answers_with_invented_ids']} answers")
    if t["tool_rounds_per_question"]:
        rounds = t["tool_rounds_per_question"]
        print(f"Tool rounds per question: min {rounds['min']}, mean {rounds['mean']}, max {rounds['max']}")
        print(f"Failed tool calls: {t['failed_tool_calls']} in {t['questions_with_failed_tool_calls']} questions")
    for label, key in (("Tool calls", "tool_calls_per_answer"), ("Input tokens", "input_tokens_per_answer"),
                       ("Output tokens", "output_tokens_per_answer"), ("Seconds", "seconds_per_answer")):
        if t[key]:
            print(f"{label} per answer: min {t[key]['min']}, mean {t[key]['mean']}, max {t[key]['max']}")
    not_correct = [r for r in records if r["verdict"] != "correct"]
    if not_correct:
        print("Not correct:")
    for r in not_correct:
        reasons = r.get("error") or r.get("no_answer") or "; ".join(f"{k} {r[k]}" for k in ("missing", "forbidden", "invented_ids") if r[k])
        print(f"  run {r['run']} {r['id']}: {reasons}")


def rescore(file: Path) -> int:
    """Scores the answers of an earlier run again with the questions and denials of today; writes <name>-rescored.json."""
    document = json.loads(file.read_text(encoding="utf-8"))
    if "ids" not in document:
        raise SystemExit(f"{file.name} does not hold the IDs of its run, so its answers cannot be scored again.")
    paths = document["ids"]["paths"]
    questions, denials = load_questions(paths)
    known = Known(paths, set(document["ids"]["readable"]), known_names(), denials)
    by_id = {q["id"]: q for q in questions}
    changed = 0
    for r in document["answers"]:
        if "answer" not in r:
            continue
        if r["id"] not in by_id:
            raise SystemExit(f"{QUESTIONS.name} has no question '{r['id']}' any more.")
        result = score(by_id[r["id"]], r["question"], r["answer"], known)
        verdict = "correct" if result.pop("correct") else "wrong"
        changed += verdict != r["verdict"]
        r.update(result, verdict=verdict)
    document["totals"] = totals(document["answers"], document["totals"]["runs"])
    document["rescored"] = datetime.now().astimezone().isoformat(timespec="seconds")
    print_totals(document["totals"], document["answers"])
    out = file.with_name(file.stem.removesuffix("-rescored") + "-rescored.json")
    out.write_text(json.dumps(document, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{changed} verdicts changed. Results: {out}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Ask the assistant the questions of the test set and score the answers.")
    parser.add_argument("--runs", type=int, default=3, help="how often every question is asked (default: 3)")
    parser.add_argument("--only", nargs="+", metavar="ID", help="ask only the questions with these ids")
    parser.add_argument("--rescore", type=Path, metavar="FILE", help="score the answers of this results file again; asks nothing")
    args = parser.parse_args()
    if args.rescore:
        return rescore(args.rescore)

    stack = seed.Stack()
    paths, readable_ids = read_ids(stack)
    questions, denials = load_questions(paths)
    known = Known(paths, readable_ids, known_names(), denials)
    if args.only:
        unknown = set(args.only) - {q["id"] for q in questions}
        if unknown:
            raise SystemExit(f"No question with the id {sorted(unknown)}")
        questions = [q for q in questions if q["id"] in args.only]

    started = datetime.now().astimezone()
    records: list[dict[str, Any]] = []
    for run in range(1, args.runs + 1):
        for q in questions:
            asked = PLACEHOLDER_RE.sub(lambda m: paths[m.group(1)], q["question"])
            result = ask(stack, asked)
            verdict = "error" if "error" in result else "wrong"
            if "answer" in result:
                result.update(score(q, asked, result["answer"], known))
                verdict = "correct" if result.pop("correct") else "wrong"
            records.append({"id": q["id"], "category": q["category"], "run": run, "question": asked, "verdict": verdict, **result})
            print(f"run {run}/{args.runs}  {q['id']:<28} {verdict:<8} {result['seconds']:>6}s", flush=True)

    note = Langfuse(stack.env).add_numbers(records)
    summary = totals(records, args.runs)
    print_totals(summary, records)
    if note:
        print(note)
    unused = unused_tools(records, args.only)
    if warning := unused_tools_warning(unused, records):
        print(warning)
    git = subprocess.run(["git", "describe", "--always", "--dirty"], cwd=HERE, capture_output=True, text=True)
    RESULTS_DIR.mkdir(exist_ok=True)
    out = RESULTS_DIR / f"{started:%Y-%m-%dT%H-%M-%S}.json"
    out.write_text(json.dumps({
        "started": started.isoformat(timespec="seconds"),
        "base_url": stack.base_url,
        # What the checkout and iam/.env say; the stack measures what it was built and started with.
        "checkout": git.stdout.strip(),
        "model": stack.env.get("LLM_MODEL", ""),
        "note": note,
        # The assistant's tools that no answer used; null for a run with --only.
        "unused_tools": unused,
        # The IDs of this run, so that --rescore still knows them after the projects were seeded again.
        "ids": {"paths": paths, "readable": sorted(readable_ids)},
        "totals": summary,
        "answers": records,
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Results: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
