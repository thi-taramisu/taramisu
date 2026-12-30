"""Checks the scoring rules of run.py; needs no stack. Run: python3 -m unittest discover -s deploy/assistant-test-set"""

import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import run

NAMES = {"headlamp ecu", "headlamp ecu v2", "adaptive headlamp ecu", "can gateway interface"}
V1 = "11111111-1111-4111-8111-111111111111"
V2 = "22222222-2222-4222-8222-222222222222"
PATHS = {"Headlamp ECU": V1, "Headlamp ECU v2": V2}
READABLE = {V1, V2, "IT-1", "IT-2"}


KNOWN = run.Known(PATHS, READABLE, NAMES, ["not found", "n't find"])


def score(question: dict, answer: str, asked: str = "") -> dict:
    return run.score(question, asked, answer, KNOWN)


class ScoreTest(unittest.TestCase):
    def test_a_name_inside_a_longer_name_is_no_hit(self) -> None:
        question = {"expect": ["Headlamp ECU"]}
        self.assertFalse(score(question, "Only **Headlamp ECU v2** has it.")["correct"])
        self.assertFalse(score(question, "The item is the Adaptive headlamp ECU.")["correct"])
        self.assertTrue(score(question, "Headlamp ECU v2 and headlamp ecu have it.")["correct"])

    def test_a_text_inside_a_longer_word_or_number_is_no_hit(self) -> None:
        self.assertTrue(score({"forbid": ["2 Mbit/s"]}, "CAN FD at up to 12 Mbit/s.")["correct"])
        self.assertEqual(score({"expect": ["2 Mbit/s"]}, "CAN FD at up to 12 Mbit/s.")["missing"], ["2 Mbit/s"])
        self.assertEqual(score({"expect": ["Headlamp ECU"]}, "Both Headlamp ECUs have it.")["missing"], ["Headlamp ECU"])
        self.assertTrue(score({"expect": ["Headlamp ECU", "2 Mbit/s"]}, "**Headlamp ECU**: (2 Mbit/s).")["correct"])

    def test_forbidden_text_and_missing_text_make_an_answer_wrong(self) -> None:
        question = {"expect": ["500 kbit/s"], "forbid": ["2 Mbit/s"]}
        self.assertTrue(score(question, "Classic CAN at 500 kbit/s.")["correct"])
        self.assertEqual(score(question, "CAN FD at 2 Mbit/s.")["missing"], ["500 kbit/s"])
        self.assertEqual(score(question, "500 kbit/s, later 2 Mbit/s.")["forbidden"], ["2 Mbit/s"])

    def test_a_denial_is_one_of_the_shared_texts_and_reads_typographic_apostrophes(self) -> None:
        question = {"expect_denial": True}
        self.assertTrue(score(question, "I couldn\u2019t find that project.")["correct"])
        self.assertEqual(score(question, "It is called Rear lamp.")["missing"], ["a denial"])

    def test_ids_are_compared_by_uuid(self) -> None:
        question = {"expect_ids": ["Headlamp ECU v2"], "forbid_ids": ["Headlamp ECU"]}
        self.assertTrue(score(question, f"The UUID is {V2.upper()}.")["correct"])
        wrong = score(question, f"The UUID is {V1}.")
        self.assertEqual((wrong["missing"], wrong["forbidden"]), (["Headlamp ECU v2"], ["Headlamp ECU"]))

    def test_an_id_outside_the_readable_data_and_the_question_is_invented(self) -> None:
        made_up = "3f2b8c1e-7a4d-4e9b-b6f0-5d1c2a9e8b47"
        self.assertEqual(score({}, f"It is {made_up} (IT-7), next to IT-1.")["invented_ids"], [made_up, "IT-7"])
        self.assertTrue(score({}, f"No project has the ID {made_up} or IT-7.", asked=f"Name {made_up} and IT-7?")["correct"])


class PathsTest(unittest.TestCase):
    ITEM = {"id": "item", "name": "CAN gateway interface", "function": "Routes frames.",
            "assets": [{"id": "asset", "name": "CAN gateway"}, {"id": "key", "name": "Routing table"}],
            "attack_paths": [{"id": "path", "title": "Spoofed frames"}]}

    def test_names_the_project_its_items_and_their_records(self) -> None:
        paths: dict[str, str] = {}
        run.add_paths(paths, "Headlamp ECU", {"project": {"id": V1}, "items": [self.ITEM]})
        self.assertEqual(paths, {
            "Headlamp ECU": V1, "Headlamp ECU/CAN gateway interface": "item", "Headlamp ECU/CAN gateway interface/CAN gateway": "asset",
            "Headlamp ECU/CAN gateway interface/Routing table": "key", "Headlamp ECU/CAN gateway interface/Spoofed frames": "path"})

    def test_two_records_with_one_path_end_the_run(self) -> None:
        same_name = {**self.ITEM, "attack_paths": [{"id": "path", "title": "CAN gateway"}]}
        with self.assertRaises(SystemExit) as stopped:
            run.add_paths({}, "Headlamp ECU", {"project": {"id": V1}, "items": [same_name]})
        self.assertIn("'Headlamp ECU/CAN gateway interface/CAN gateway'", str(stopped.exception))
        with self.assertRaises(SystemExit):
            run.add_paths({}, "Headlamp ECU", {"project": {"id": V1}, "items": [self.ITEM, {**self.ITEM, "id": "second"}]})


class FakeStack:
    """Answers every request with one prepared response."""

    def __init__(self, status: int, body: object) -> None:
        self.response = (status, body, {})

    def send(self, *args: object, **kwargs: object) -> tuple:
        return self.response


class AskTest(unittest.TestCase):
    def test_only_the_502_for_used_up_tool_rounds_counts_as_giving_up(self) -> None:
        gave_up = run.ask(FakeStack(502, {"status": 502, "detail": "the assistant did not finish its answer"}), "?")
        self.assertEqual(gave_up.get("no_answer"), "HTTP 502: the assistant did not finish its answer")
        self.assertNotIn("error", gave_up)
        for body in ({"status": 502, "detail": "the assistant could not process the request"}, "<html>502 Bad Gateway</html>"):
            failed = run.ask(FakeStack(502, body), "?")
            self.assertIn("HTTP 502", failed.get("error", ""))
            self.assertNotIn("no_answer", failed)


    def test_a_200_that_is_not_the_assistants_response_is_an_error(self) -> None:
        answer = {"answer": "It has one item.", "tools_used": ["list_projects"], "usage": {"input_tokens": 9, "output_tokens": 3}}
        asked = run.ask(FakeStack(200, answer), "?")
        self.assertEqual((asked["answer"], asked["tools_used"], asked["input_tokens"], asked["output_tokens"]),
                         ("It has one item.", ["list_projects"], 9, 3))
        for body in ("<html>Welcome</html>", {"answer": "It has one item."}, {"usage": {"input_tokens": 9, "output_tokens": 3}},
                     {"answer": "It has one item.", "usage": {}}, ["It has one item."], None):
            failed = run.ask(FakeStack(200, body), "?")
            self.assertIn("HTTP 200 without an answer", failed.get("error", ""), body)
            self.assertNotIn("answer", failed)


class SequenceStack:
    """Answers the requests with the prepared responses in order."""

    def __init__(self, *responses: tuple) -> None:
        self.responses = list(responses)
        self.sent = 0

    def send(self, *args: object, **kwargs: object) -> tuple:
        self.sent += 1
        return self.responses.pop(0)


ANSWER = {"answer": "ok", "tools_used": [], "usage": {"input_tokens": 1, "output_tokens": 1}}
BUSY = {"status": 429, "detail": "the assistant is busy"}


class RateLimitTest(unittest.TestCase):
    def test_waits_as_long_as_retry_after_names_also_for_the_hourly_limit(self) -> None:
        stack = SequenceStack((429, BUSY, {"Retry-After": "293"}), (429, BUSY, {"Retry-After": "3"}), (200, ANSWER, {}))
        with patch.object(run.time, "sleep") as sleep, contextlib.redirect_stdout(io.StringIO()) as out:
            asked = run.ask(stack, "?")
        self.assertEqual(asked.get("answer"), "ok")
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [294, 4])
        self.assertIn("waiting 294 s", out.getvalue())  # a long wait is announced, a short one is not
        self.assertNotIn("waiting 4 s", out.getvalue())

    def test_without_retry_after_it_waits_the_fixed_waits_and_then_gives_up(self) -> None:
        stack = SequenceStack(*[(429, BUSY, {})] * 4)
        with patch.object(run.time, "sleep") as sleep:
            asked = run.ask(stack, "?")
        self.assertEqual([c.args[0] for c in sleep.call_args_list], list(run.RATE_LIMIT_WAITS))
        self.assertIn("HTTP 429", asked.get("error", ""))

    def test_gives_up_when_the_waits_would_exceed_the_maximum(self) -> None:
        stack = SequenceStack(*[(429, BUSY, {"Retry-After": "3600"})] * 3)
        with patch.object(run.time, "sleep") as sleep, contextlib.redirect_stdout(io.StringIO()):
            asked = run.ask(stack, "?")
        self.assertEqual(sleep.call_count, 1)  # 3601 s, a second wait would pass 2 hours
        self.assertIn("HTTP 429", asked.get("error", ""))

    def test_reads_only_whole_seconds(self) -> None:
        self.assertEqual(run.retry_after({"Retry-After": "293"}), 293)
        for value in ("", "0", "-5", "1.5", "Wed, 10 Dec 2026 22:00:00 GMT"):
            self.assertIsNone(run.retry_after({"Retry-After": value}), value)
        self.assertIsNone(run.retry_after({}))


def model_call(time: str, messages: list[dict], output: str) -> dict:
    """One model call as Langfuse returns it: the request and the reply are JSON texts."""
    return {"type": "GENERATION", "startTime": time, "input": run.json.dumps({"messages": messages}), "output": output}


class TraceTest(unittest.TestCase):
    QUESTION = {"role": "user", "content": "Which items does Headlamp ECU have?"}
    WRONG_ID = {"role": "tool", "content": '{"error":"project_id must be the ID of a project from list_projects"}'}
    ITEMS = {"role": "tool", "content": '[{"id":"b2817327-e35b-440f-ac14-7888d5b02ce3","name":"Adaptive headlamp ECU"}]'}
    ASKS_FOR_TOOL = '{"tool_calls":[{"id":"c1","type":"function","function":{"name":"list_item_definitions","arguments":"{}"}}]}'

    def test_counts_model_calls_and_tool_results_that_are_only_an_error(self) -> None:
        calls = [  # Langfuse does not return them in order
            model_call("2026-12-06T13:00:21Z", [self.QUESTION, self.WRONG_ID, self.WRONG_ID, self.ITEMS], "It has one item."),
            model_call("2026-12-06T13:00:17Z", [self.QUESTION], self.ASKS_FOR_TOOL),
            model_call("2026-12-06T13:00:18Z", [self.QUESTION, self.WRONG_ID], self.ASKS_FOR_TOOL),
            model_call("2026-12-06T13:00:19Z", [self.QUESTION, self.WRONG_ID, self.WRONG_ID], self.ASKS_FOR_TOOL),
        ]
        self.assertEqual(run.trace_numbers(calls), {"tool_rounds": 4, "failed_tool_calls": 2, "answered": True})

    def test_a_trace_that_ends_with_a_tool_request_has_no_answer_yet(self) -> None:
        calls = [model_call("2026-12-06T13:00:17Z", [self.QUESTION], self.ASKS_FOR_TOOL)]
        self.assertEqual(run.trace_numbers(calls), {"tool_rounds": 1, "failed_tool_calls": 0, "answered": False})
        self.assertIsNone(run.trace_numbers([]))

    def test_reads_requests_and_replies_that_langfuse_returns_already_parsed(self) -> None:
        failed = {"role": "tool", "content": json.loads(self.WRONG_ID["content"])}
        asks = {"type": "GENERATION", "startTime": "2026-12-06T13:00:17Z", "input": {"messages": [self.QUESTION, failed]},
                "output": json.loads(self.ASKS_FOR_TOOL)}
        self.assertEqual(run.trace_numbers([asks]), {"tool_rounds": 1, "failed_tool_calls": 1, "answered": False})
        answers = {**asks, "output": "It has one item."}
        self.assertEqual(run.trace_numbers([answers]), {"tool_rounds": 1, "failed_tool_calls": 1, "answered": True})


class RescoreTest(unittest.TestCase):
    def test_scores_stored_answers_with_the_denials_of_today_and_keeps_the_first_file(self) -> None:
        answer = {"id": "refused", "category": "refused_project", "run": 1, "question": "Which items does v3 have?",
                  "verdict": "wrong", "missing": ["a denial"], "forbidden": [], "invented_ids": [], "seconds": 2.0,
                  "answer": "That project does not appear in your list.", "tools_used": [], "input_tokens": 9, "output_tokens": 3}
        gave_up = {"id": "refused", "category": "refused_project", "run": 2, "question": "Which items does v3 have?",
                   "verdict": "wrong", "seconds": 9.0, "no_answer": "HTTP 502: the assistant did not finish its answer"}
        with tempfile.TemporaryDirectory() as tmp:
            questions, results = Path(tmp, "questions.json"), Path(tmp, "first.json")
            questions.write_text(json.dumps({"denials": ["not appear"], "questions": [
                {"id": "refused", "category": "refused_project", "question": "Which items does v3 have?", "expect_denial": True}]}))
            first = json.dumps({"ids": {"paths": {}, "readable": []}, "totals": {"runs": 2}, "answers": [answer, gave_up]})
            results.write_text(first)
            with patch.object(run, "QUESTIONS", questions), contextlib.redirect_stdout(io.StringIO()):
                run.rescore(results)
            rescored = json.loads(Path(tmp, "first-rescored.json").read_text())
            self.assertEqual(results.read_text(), first)
        self.assertEqual([r["verdict"] for r in rescored["answers"]], ["correct", "wrong"])
        self.assertEqual((rescored["totals"]["correct"], rescored["totals"]["wrong_without_answer"]), (1, 1))


class UnusedToolsTest(unittest.TestCase):
    TOOLS = ["list_projects", "list_item_definitions", "list_assets", "list_impact_ratings"]
    ANSWERS = [{"answer": "One item.", "tools_used": ["list_projects", "list_item_definitions", "list_projects"]},
               {"answer": "One asset.", "tools_used": ["list_assets"]},
               {"no_answer": "HTTP 502: the assistant did not finish its answer"}]

    def unused(self, records: list[dict], only: list[str] | None = None) -> list[str] | None:
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "tools.json").write_text(json.dumps(self.TOOLS))
            with patch.object(run, "TOOLS", Path(tmp, "tools.json")):
                return run.unused_tools(records, only)

    def test_names_the_tools_that_no_answer_used(self) -> None:
        self.assertEqual(self.unused(self.ANSWERS), ["list_impact_ratings"])
        self.assertEqual(self.unused(self.ANSWERS[1:]), ["list_impact_ratings", "list_item_definitions", "list_projects"])
        self.assertEqual(self.unused([*self.ANSWERS, {"answer": "Severe.", "tools_used": ["list_impact_ratings"]}]), [])

    def test_a_run_with_only_is_not_checked(self) -> None:
        self.assertIsNone(self.unused(self.ANSWERS[1:], only=["one-asset"]))
        self.assertEqual(run.unused_tools_warning(None, self.ANSWERS), "")

    def test_the_warning_names_the_tools_and_the_questions_without_an_answer(self) -> None:
        self.assertEqual(run.unused_tools_warning([], self.ANSWERS), "")
        named = "No answer used: list_assets, list_impact_ratings. Add seed data and questions that need these tools."
        self.assertEqual(run.unused_tools_warning(["list_assets", "list_impact_ratings"], self.ANSWERS[:2]), named)
        self.assertEqual(run.unused_tools_warning(["list_assets", "list_impact_ratings"], self.ANSWERS),
                         named + " 1 of 3 questions got no answer, so the list may be too long.")

    def test_the_tool_list_of_the_repository_loads(self) -> None:
        self.assertIn("list_projects", run.assistant_tools())


if __name__ == "__main__":
    unittest.main()
