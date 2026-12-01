# Runs inside the sandbox's Python worker, next to the solution. It compiles the solution, calls the
# entry function for one case, and describes the returned value in the runner's value format
# (src/runner/value.ts) as JSON text. The comparison with the expected value happens on the page.

import ast
import json
import linecache
import math
import reprlib
import sys
import traceback

_FILE = "solution.py"
_MAX_SAFE = 2**53 - 1
_MAX_NODES = 100_000
_MAX_CHARS = 1_000_000
_MAX_DEPTH = 64
_MAX_TEXT = 200
_MAX_MESSAGE = 2000
_MAX_TRACE_FRAMES = 20

_code = None
_repr = reprlib.Repr()
_repr.maxstring = 60
_repr.maxother = 60


def _clip(text, limit):
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _error(exc):
    frames = [f for f in traceback.extract_tb(exc.__traceback__) if f.filename == _FILE]
    error = {"name": type(exc).__name__, "message": _clip(str(exc), _MAX_MESSAGE)}
    if frames:
        error["line"] = frames[-1].lineno
        shown = frames[-_MAX_TRACE_FRAMES:]
        lines = []
        if len(frames) > len(shown):
            lines.append(f"… {len(frames) - len(shown)} earlier frames")
        for frame in shown:
            lines.append(f"{frame.name} line {frame.lineno}")
            if frame.line:
                lines.append(f"    {frame.line.strip()}")
        error["trace"] = _clip("\n".join(lines), 6000)
    return error


def compile_solution(source):
    """Compiles the solution once per run; JSON {"ok": true} or {"error": {...}}."""
    global _code
    linecache.cache[_FILE] = (len(source), None, source.splitlines(True), _FILE)
    try:
        _code = compile(source, _FILE, "exec", dont_inherit=True)
    except SyntaxError as exc:
        error = {"name": type(exc).__name__, "message": _clip(str(exc.msg), _MAX_MESSAGE)}
        if exc.lineno:
            error["line"] = exc.lineno
        if exc.offset:
            error["column"] = exc.offset
        return json.dumps({"error": error})
    except (ValueError, MemoryError) as exc:
        return json.dumps({"error": {"name": type(exc).__name__, "message": str(exc)}})
    return json.dumps({"ok": True})


def _key(key):
    """A dict key as json.dumps converts it, or None when it has no JSON form."""
    if isinstance(key, str):
        return key
    if key is True:
        return "true"
    if key is False:
        return "false"
    if key is None:
        return "null"
    if isinstance(key, int):
        return str(int(key))
    if isinstance(key, float):
        if math.isnan(key):
            return "NaN"
        if math.isinf(key):
            return "Infinity" if key > 0 else "-Infinity"
        return float.__repr__(key)
    return None


def _other(value):
    try:
        text = f"{type(value).__name__} {_repr.repr(value)}"
    except Exception:
        text = type(value).__name__
    return {"type": "other", "text": _clip(text, _MAX_TEXT)}


def encode(value):
    state = {"nodes": 0, "chars": 0}

    def visit(item, depth):
        state["nodes"] += 1
        if state["nodes"] > _MAX_NODES or depth > _MAX_DEPTH:
            return {"type": "truncated"}
        if item is None:
            return {"type": "null"}
        if item is True or item is False:
            return {"type": "bool", "value": item}
        if isinstance(item, int):
            number = int(item)
            if -_MAX_SAFE <= number <= _MAX_SAFE:
                return {"type": "number", "value": number}
            try:
                return {"type": "bigint", "digits": str(number)}
            except ValueError:
                return {"type": "other", "text": "int too long to show"}
        if isinstance(item, float):
            if math.isnan(item):
                return {"type": "number", "special": "NaN"}
            if math.isinf(item):
                return {"type": "number", "special": "Infinity" if item > 0 else "-Infinity"}
            return {"type": "number", "value": float(item)}
        if isinstance(item, str):
            state["chars"] += len(item)
            if state["chars"] > _MAX_CHARS:
                return {"type": "truncated"}
            return {"type": "string", "value": str(item)}
        if isinstance(item, (list, tuple)):
            items = []
            for child in item:
                encoded = visit(child, depth + 1)
                items.append(encoded)
                if encoded["type"] == "truncated":
                    break
            return {"type": "array", "items": items}
        if isinstance(item, dict):
            entries = []
            seen = set()
            for key, child in item.items():
                name = _key(key)
                if name is None:
                    return {"type": "other", "text": f"dict with a {type(key).__name__} key"}
                if name in seen:
                    return {"type": "other", "text": f"dict whose keys repeat as JSON: {name}"}
                seen.add(name)
                state["chars"] += len(name)
                if state["chars"] > _MAX_CHARS:
                    entries.append([name[:100], {"type": "truncated"}])
                    break
                encoded = visit(child, depth + 1)
                entries.append([name, encoded])
                if encoded["type"] == "truncated":
                    break
            return {"type": "object", "entries": entries}
        return _other(item)

    return visit(value, 0)


def run_case(entry, args_json):
    """Runs the solution's top level (as module "solution", so `if __name__ == "__main__"` blocks
    do not run), then the entry with fresh arguments. Returns JSON text."""
    args = json.loads(args_json)
    namespace = {"__name__": "solution"}
    try:
        exec(_code, namespace)
        function = namespace.get(entry)
        if not callable(function):
            return json.dumps({"missing": True})
        value = function(*args)
    except BaseException as exc:  # noqa: BLE001 — SystemExit and KeyboardInterrupt are the solution's too
        return json.dumps({"error": _error(exc)})
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
    try:
        return json.dumps({"value": encode(value)})
    except BaseException as exc:  # noqa: BLE001
        return json.dumps({"error": _error(exc)})


def run_script(source):
    """Runs the code once as the main module. A final expression gives the value, as at the
    interactive prompt (None gives none). JSON {"syntax": {...}}, {"error": {...}} or {"value"?}."""
    linecache.cache[_FILE] = (len(source), None, source.splitlines(True), _FILE)
    try:
        tree = ast.parse(source, _FILE)
        last = None
        if tree.body and isinstance(tree.body[-1], ast.Expr):
            last = ast.Expression(tree.body.pop().value)
        body = compile(tree, _FILE, "exec", dont_inherit=True)
        final = None if last is None else compile(last, _FILE, "eval", dont_inherit=True)
    except SyntaxError as exc:
        error = {"name": type(exc).__name__, "message": _clip(str(exc.msg), _MAX_MESSAGE)}
        if exc.lineno:
            error["line"] = exc.lineno
        if exc.offset:
            error["column"] = exc.offset
        return json.dumps({"syntax": error})
    except (ValueError, MemoryError, RecursionError) as exc:
        return json.dumps({"syntax": {"name": type(exc).__name__, "message": str(exc)}})
    namespace = {"__name__": "__main__"}
    try:
        exec(body, namespace)
        value = None if final is None else eval(final, namespace)
    except BaseException as exc:  # noqa: BLE001 — SystemExit and KeyboardInterrupt are the code's too
        return json.dumps({"error": _error(exc)})
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
    if value is None:
        return json.dumps({})
    try:
        return json.dumps({"value": encode(value)})
    except BaseException as exc:  # noqa: BLE001
        return json.dumps({"error": _error(exc)})
