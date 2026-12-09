"""Checks which projects seed.py and run.py take for the test set; needs no stack."""

import contextlib
import io
import unittest

import run
import seed

SHARED = {"id": "shared", "name": "Headlamp ECU", "role": "EDITOR", "version": 4}
OWN = {"id": "own", "name": "Headlamp ECU", "role": "OWNER", "version": 2}
OTHER = {"id": "other", "name": "Rear lamp", "role": "OWNER", "version": 1}


class FakeStack:
    """Lists the same projects for every user and notes the other calls."""

    def __init__(self, projects: list[dict]) -> None:
        self.projects = projects
        self.calls: list[tuple[str, str]] = []

    def expect(self, status: int, user: str, method: str, path: str, **kwargs: object) -> object:
        if (method, path) == ("GET", "/api/v1/projects"):
            return self.projects
        self.calls.append((method, path))
        if path.endswith("/export"):
            return {"project": {"id": path.split("/")[4]}, "items": []}
        return {"id": "imported"} if method == "POST" else None


def seeded(stack: FakeStack, replace: bool) -> dict[str, str]:
    with contextlib.redirect_stdout(io.StringIO()):
        return seed.seed(stack, replace)


class OwnedTest(unittest.TestCase):
    def test_a_shared_project_of_the_same_name_is_not_taken_for_the_seeded_one(self) -> None:
        stack = FakeStack([SHARED, OWN, OTHER])
        self.assertEqual(seeded(stack, replace=False)["headlamp-ecu.json"], "own")
        self.assertEqual(stack.calls, [("POST", "/api/v1/projects/import")] * 2)  # the two other files, nothing deleted

    def test_replace_deletes_only_the_project_the_user_owns(self) -> None:
        stack = FakeStack([SHARED, OWN, OTHER])
        seeded(stack, replace=True)
        self.assertEqual([path for method, path in stack.calls if method == "DELETE"], ["/api/v1/projects/own"])

    def test_only_a_shared_project_of_that_name_means_the_file_is_imported(self) -> None:
        stack = FakeStack([SHARED])
        self.assertEqual(seeded(stack, replace=False)["headlamp-ecu.json"], "imported")
        self.assertEqual([method for method, _ in stack.calls], ["POST", "POST", "POST"])

    def test_the_runner_reads_the_ids_of_the_owned_project(self) -> None:
        names = ["Headlamp ECU", "Headlamp ECU v2", "Headlamp ECU v3"]
        stack = FakeStack([SHARED] + [{"id": f"own-{n}", "name": name, "role": "OWNER"} for n, name in enumerate(names)])
        paths, _ = run.read_ids(stack)
        self.assertEqual(paths, {"Headlamp ECU": "own-0", "Headlamp ECU v2": "own-1", "Headlamp ECU v3": "own-2"})


if __name__ == "__main__":
    unittest.main()
