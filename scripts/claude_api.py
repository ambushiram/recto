"""
claude_api.py - the one place that talks to the Claude API.

The other scripts (score_books.py, describe.py) import this; you never run it directly.

What it does:
  - reads your API key from api_key.txt in the project folder (never committed, see .gitignore)
  - sends one request and returns Claude's answer as text
  - keeps the long instructions (rubric/guide) in the prompt cache, so repeat requests are cheaper
  - adds up the tokens used, so each run can print roughly what it cost

Setup (once):
  pip install anthropic
  put your key in api_key.txt (one line, starts with sk-ant-)
"""

import json
import os
import sys
import threading
from pathlib import Path

# never crash on a character the Windows console can't show
for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(errors="replace")
    except (AttributeError, ValueError):
        pass

PROJECT = Path(__file__).parent.parent
KEY_FILE = PROJECT / "api_key.txt"

DEFAULT_MODEL = "claude-sonnet-5-5"

# US dollars per million tokens (standard, non-batch). Only used to print an estimate.
# Check https://platform.claude.com/docs/en/about-claude/pricing if this looks off.
PRICES = {
    "claude-sonnet-5-5": {"input": 2.00, "output": 10.00, "cache_write": 2.50, "cache_read": 0.10},
    "claude-haiku-5-5": {"input": 0.10, "output": 0.50, "cache_write": 0.125, "cache_read": 0.01},
    "claude-opus-5-5": {"input": 4.00, "output": 20.00, "cache_write": 5.00, "cache_read": 0.20},
}


class EmptyAnswer(Exception):
    """Claude sent no text back (e.g. it ran out of room). The scripts count it as a failed try."""


class FatalError(Exception):
    """A problem that retrying won't fix (bad key, no credit...). The scripts stop and save."""


def stop(message):
    print("\n" + message)
    sys.exit(1)


def read_key():
    """api_key.txt first, then the ANTHROPIC_API_KEY environment variable."""
    key = ""
    if KEY_FILE.exists():
        # utf-8-sig drops the invisible marker Notepad sometimes adds at the start
        key = KEY_FILE.read_text(encoding="utf-8-sig").strip()
    if not key:
        key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if not key:
        stop("No API key found.\n"
             f"Create the file {KEY_FILE.name} in the project folder and paste your key into it "
             "(one line, starts with sk-ant-).")
    if not key.startswith("sk-ant-"):
        stop(f"The key in {KEY_FILE.name} doesn't look right: it should start with sk-ant-.\n"
             "Copy it again from the Claude Console (API keys page).")
    return key


class Claude:
    def __init__(self, model=DEFAULT_MODEL):
        try:
            import anthropic
        except ImportError:
            stop("The anthropic package isn't installed. Run:   pip install anthropic")
        self.anthropic = anthropic
        # max_retries: the library itself waits and retries on rate limits, overload and
        # dropped connections, so the scripts only have to deal with bad answers.
        self.client = anthropic.Anthropic(api_key=read_key(), max_retries=6, timeout=120)
        self.model = model
        # Sonnet 5.5 thinks before answering unless told not to; that thinking eats into
        # max_tokens and costs money. These short, rule-based jobs don't need it.
        self.thinking = {"type": "between_tools"}
        self.lock = threading.Lock()
        self.tokens = {"input": 0, "output": 0, "cache_write": 0, "cache_read": 0}
        self.requests = 0

    def ask(self, instructions, messages, max_tokens=4000):
        """instructions: the long fixed text (cached). messages: the conversation so far,
        e.g. [{"role": "user", "content": "..."}]. Returns the answer text."""
        a = self.anthropic
        while True:
            options = {"thinking": self.thinking} if self.thinking else {}
            try:
                response = self.client.messages.create(**self.params(instructions, messages, max_tokens))
                break
            except a.AuthenticationError:
                raise FatalError("The API key was rejected. Check api_key.txt, or make a new key in the Claude Console.")
            except a.PermissionDeniedError as error:
                raise FatalError(f"The API refused the request: {error}")
            except a.BadRequestError as error:
                if "credit" in str(error).lower():
                    raise FatalError("Your API credit has run out. Add credit in the Claude Console (Billing), "
                                     "then run the same command again; finished items are kept.")
                if options and "thinking" in str(error).lower():
                    self.thinking = None  # this model doesn't take that setting; use its default
                    continue
                raise
            except a.NotFoundError:
                raise FatalError(f"Model '{self.model}' wasn't found. Check the name, or leave out --model.")

        self.count(response.usage)
        return answer_text(response)

    def params(self, instructions, messages, max_tokens=4000):
        """Everything one request sends. Used for normal requests and for batches."""
        params = {
            "model": self.model,
            "max_tokens": max_tokens,
            "system": [{"type": "text", "text": instructions, "cache_control": {"type": "ephemeral"}}],
            "messages": messages,
        }
        if self.thinking:
            params["thinking"] = self.thinking
        return params

    def count(self, usage, batch=False):
        """Adds one answer's tokens to the running total (batch answers cost half)."""
        share = 0.5 if batch else 1.0
        with self.lock:
            self.requests += 1
            self.tokens["input"] += share * (usage.input_tokens or 0)
            self.tokens["output"] += share * (usage.output_tokens or 0)
            self.tokens["cache_write"] += share * (getattr(usage, "cache_creation_input_tokens", 0) or 0)
            self.tokens["cache_read"] += share * (getattr(usage, "cache_read_input_tokens", 0) or 0)

    # ---- Batch API: many requests sent at once, answered within 24 hours, half price ----

    def send_batch(self, requests):
        """requests: [(custom_id, params), ...]. Returns the batch id."""
        try:
            batch = self.client.messages.batches.create(
                requests=[{"custom_id": cid, "params": p} for cid, p in requests])
        except self.anthropic.AuthenticationError:
            raise FatalError("The API key was rejected. Check api_key.txt, or make a new key in the Claude Console.")
        except self.anthropic.BadRequestError as error:
            if "credit" in str(error).lower():
                raise FatalError("Your API credit has run out. Add credit in the Claude Console (Billing).")
            raise
        return batch.id

    def batch_status(self, batch_id):
        """(finished?, {'processing': n, 'succeeded': n, 'errored': n, ...})"""
        batch = self.client.messages.batches.retrieve(batch_id)
        counts = batch.request_counts
        numbers = {k: getattr(counts, k, 0) for k in ("processing", "succeeded", "errored", "canceled", "expired")}
        return batch.processing_status == "ended", numbers

    def batch_answers(self, batch_id):
        """Yields (custom_id, answer text or None, problem or None) for a finished batch."""
        for entry in self.client.messages.batches.results(batch_id):
            result = entry.result
            if result.type != "succeeded":
                yield entry.custom_id, None, f"the batch request {result.type}"
                continue
            self.count(result.message.usage, batch=True)
            try:
                yield entry.custom_id, answer_text(result.message), None
            except EmptyAnswer as error:
                yield entry.custom_id, None, str(error)


    def cost(self):
        prices = PRICES.get(self.model)
        if prices is None:
            return None
        return sum(self.tokens[k] * prices[k] for k in self.tokens) / 1_000_000

    def summary(self):
        cost = self.cost()
        money = f"about ${cost:.2f}" if cost is not None else "unknown price for this model"
        return f"{self.requests} requests, {money}"


def extract_json(text):
    """Pulls the JSON out of an answer, ignoring ```json fences or stray words around it."""
    starts = [i for i in (text.find("["), text.find("{")) if i != -1]
    if not starts:
        raise ValueError("the answer contained no JSON")
    start = min(starts)
    end = text.rfind("]" if text[start] == "[" else "}")
    return json.loads(text[start:end + 1])


def run_jobs(items, work, on_done, workers=4):
    """Runs work(item) for every item, a few at a time, and calls on_done(item, (result, problems))
    in the main thread as each one finishes (so saving never happens twice at once).
    Stops cleanly on Ctrl+C or a FatalError; whatever finished is already saved by on_done.
    Returns True if everything ran, False if it was stopped early."""
    from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait

    pool = ThreadPoolExecutor(max_workers=workers)
    pending = {pool.submit(work, item): item for item in items}
    try:
        while pending:
            # short timeout so Ctrl+C is noticed quickly on Windows too
            finished, _ = wait(pending, timeout=0.5, return_when=FIRST_COMPLETED)
            for future in finished:
                item = pending.pop(future)
                try:
                    outcome = future.result()  # re-raises FatalError from the worker
                except FatalError:
                    raise
                except Exception as error:  # anything else: count this one item as failed
                    outcome = (None, [f"{type(error).__name__}: {error}"])
                on_done(item, outcome)
        pool.shutdown()
        return True
    except FatalError as error:
        print("\n" + str(error))
    except KeyboardInterrupt:
        print("\nStopped (Ctrl+C).")
    for future in pending:
        future.cancel()
    print("Waiting for requests already in progress to finish...")
    pool.shutdown(wait=True, cancel_futures=True)
    for future, item in pending.items():  # keep answers that arrived while stopping
        if future.done() and not future.cancelled() and future.exception() is None:
            on_done(item, future.result())
    return False


def answer_text(message):
    text = "".join(block.text for block in message.content if block.type == "text").strip()
    if not text:
        raise EmptyAnswer(f"the answer was empty (stop reason: {message.stop_reason})")
    return text
