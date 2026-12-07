"""Run unittest discovery with a practical asyncio slow-callback diagnostic."""

import os
import re
import runpy
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.runner import get_theme

SLOW_CALLBACK_SECONDS = 0.25
ROOT = Path(__file__).resolve().parents[2]


def format_progress(markers: str, stream) -> str:
    """Use unittest's terminal theme for parallel progress markers."""
    theme = get_theme(tty_file=stream).unittest
    colors = {
        ".": theme.passed,
        "F": theme.fail,
        "E": theme.fail,
        "u": theme.fail,
        "s": theme.warn,
        "x": theme.warn,
    }
    return "".join(f"{colors[marker]}{marker}{theme.reset}" for marker in markers)


def run_parallel(directory: Path, workers: int, *, verbose: bool = False) -> int:
    """Run top-level test modules in isolated processes and report every result."""
    modules = sorted(path.stem for path in directory.glob("test*.py"))
    if not modules:
        print("No test modules found", file=sys.stderr)
        return 1
    shards = [modules[index::workers] for index in range(workers)]
    env = os.environ.copy()
    env["PYTHONPATH"] = os.pathsep.join(
        filter(None, (str(directory.resolve()), env.get("PYTHONPATH", "")))
    )
    processes = []
    started = time.monotonic()
    progress_read, progress_write = os.pipe()
    env["COMPANION_TEST_PROGRESS_FD"] = str(progress_write)

    def show_progress():
        with os.fdopen(progress_read, "rb") as progress:
            while chunk := progress.read1(4096):
                sys.stdout.write(format_progress(chunk.decode("ascii"), sys.stdout))
                sys.stdout.flush()

    progress_thread = threading.Thread(target=show_progress, daemon=True)
    progress_thread.start()
    with tempfile.TemporaryDirectory(prefix="companion-tests-") as temporary:
        try:
            for index, shard in enumerate(shards):
                if not shard:
                    continue
                output = open(Path(temporary) / str(index), "w+b")
                command = [
                    sys.executable,
                    "-m",
                    "scripts.src.unittest_runner",
                    "-v" if verbose else "-q",
                    *shard,
                ]
                process = subprocess.Popen(
                    command,
                    cwd=ROOT,
                    env=env,
                    stdout=output,
                    stderr=subprocess.STDOUT,
                    pass_fds=(progress_write,),
                )
                processes.append((process, output))
            os.close(progress_write)
            progress_write = -1
            for process, _ in processes:
                process.wait()
            progress_thread.join()
            print()
            counts = []
            for index, (process, output) in enumerate(processes, 1):
                output.seek(0)
                text = output.read().decode("utf-8", errors="replace")
                print(f"Test shard {index}/{len(processes)}:\n{text}", flush=True)
                if match := re.search(r"^Ran (\d+) tests? in ", text, re.MULTILINE):
                    counts.append(int(match.group(1)))
            if len(counts) == len(processes):
                print(
                    f"Ran {sum(counts)} tests across {len(processes)} shards "
                    f"in {time.monotonic() - started:.2f}s.",
                    flush=True,
                )
            return int(any(process.returncode != 0 for process, _ in processes))
        finally:
            if progress_write != -1:
                os.close(progress_write)
            for process, output in processes:
                if process.poll() is None:
                    process.terminate()
                    process.wait()
                output.close()
            progress_thread.join()


def configure_progress() -> None:
    """Send worker progress independently from captured failure output."""
    descriptor = os.environ.pop("COMPANION_TEST_PROGRESS_FD", None)
    if descriptor is None:
        return
    fd = int(descriptor)

    class ProgressResult(unittest.TextTestResult):
        def addSuccess(self, test):
            super().addSuccess(test)
            os.write(fd, b".")

        def addFailure(self, test, err):
            super().addFailure(test, err)
            os.write(fd, b"F")

        def addError(self, test, err):
            super().addError(test, err)
            os.write(fd, b"E")

        def addSkip(self, test, reason):
            super().addSkip(test, reason)
            os.write(fd, b"s")

        def addExpectedFailure(self, test, err):
            super().addExpectedFailure(test, err)
            os.write(fd, b"x")

        def addUnexpectedSuccess(self, test):
            super().addUnexpectedSuccess(test)
            os.write(fd, b"u")

        def addSubTest(self, test, subtest, err):
            super().addSubTest(test, subtest, err)
            if err is not None:
                os.write(
                    fd, b"F" if issubclass(err[0], test.failureException) else b"E"
                )

    unittest.TextTestRunner.resultclass = ProgressResult


def configure_asyncio_diagnostics() -> None:
    """Raise isolated-test slow-callback warnings without disabling debug checks."""
    setup = unittest.IsolatedAsyncioTestCase._setupAsyncioRunner
    if getattr(setup, "_companion_slow_callback_threshold", None) is not None:
        return

    def configure(case: unittest.IsolatedAsyncioTestCase) -> None:
        setup(case)
        case._asyncioRunner.get_loop().slow_callback_duration = SLOW_CALLBACK_SECONDS

    configure._companion_slow_callback_threshold = SLOW_CALLBACK_SECONDS
    unittest.IsolatedAsyncioTestCase._setupAsyncioRunner = configure


def main() -> None:
    arguments = sys.argv[1:]
    directory = ROOT / "tests"
    if arguments in (["discover", "-s", "tests"], ["discover", "-s", "tests", "-v"]):
        # Keep unittest's recursive discovery if subdirectories become packages.
        if not any(
            path.name == "__init__.py" for path in directory.rglob("__init__.py")
        ):
            workers = min(4, os.process_cpu_count() or 1)
            if workers > 1:
                raise SystemExit(
                    run_parallel(directory, workers, verbose=arguments[-1] == "-v")
                )
    configure_progress()
    configure_asyncio_diagnostics()
    runpy.run_module("unittest", run_name="__main__")


if __name__ == "__main__":
    main()
