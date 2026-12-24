"""Runs the Python half of random programs, and shows values the way Qulf does.

Reads a JSON list of programs, and writes a JSON list of [output, why it stopped].
"""

import json
import math
import sys
from decimal import ROUND_HALF_UP, Context, Decimal


class Stop(Exception):
    pass


# Random programs can double something again and again. Those that do too much are
# stopped with the reason "too long", and are not compared.
MOST_WORK = 20_000
work_left = 0


def work(amount=1):
    global work_left
    work_left -= amount
    if work_left < 0:
        raise Stop("too long")
    return True


def limited(items):
    for item in items:
        work()
        yield item


def join(a, b):
    work(1 + len(b) // 100)
    if len(a) + len(b) > MOST_WORK:
        raise Stop("too long")
    return a + b


def fits(number):
    if isinstance(number, int) and not -(2**31) <= number < 2**31:
        raise Stop("too large")
    return number


def add(a, b):
    return fits(a + b)


def sub(a, b):
    return fits(a - b)


def mul(a, b):
    return fits(a * b)


def rounded_down(number):
    return number if math.isnan(number) or abs(number) >= 2**52 else float(math.floor(number))


def divided(a, b):
    try:
        return float(a) / float(b)
    except ZeroDivisionError:
        raise Stop("zero") from None


def div(a, b):
    return divided(a, b)


def down(a, b):
    if b == 0:
        raise Stop("zero")
    if isinstance(a, int) and isinstance(b, int):
        return fits(a // b)
    number = rounded_down(divided(a, b))
    if not -(2**31) <= number < 2**31:
        raise Stop("too large")
    return int(number)


def mod(a, b):
    if b == 0:
        raise Stop("zero")
    if isinstance(a, int) and isinstance(b, int):
        return a % b
    a, b = float(a), float(b)
    rest = a - rounded_down(a / b) * b
    return 0.0 if rest * b < 0 else rest


def total(numbers):
    result = 0
    for number in numbers:
        result = add(result, number)
    return result


def at(items, index):
    try:
        return items[index]
    except IndexError:
        raise Stop("no item") from None


def put(items, index, value):
    at(items, index)
    items[index] = value


def drop(dictionary, key):
    if key not in dictionary:
        raise Stop("no key")
    del dictionary[key]


def show_decimal(number):
    if math.isnan(number):
        return "not a number"
    if math.isinf(number):
        return "infinity" if number > 0 else "-infinity"
    if number == 0:
        return "0.0"
    sign, digits, power = Context(prec=15, rounding=ROUND_HALF_UP).create_decimal(Decimal(number)).as_tuple()
    text = "".join(map(str, digits))
    before = len(text) + power
    text = text.rstrip("0")
    if -4 <= before - 1 < 16:
        if before <= 0:
            text = "0." + "0" * -before + text
        else:
            text = text.ljust(before, "0")
            text = text[:before] + "." + (text[before:] or "0")
    else:
        text = text[0] + ("." + text[1:] if len(text) > 1 else "") + f"e{before - 1:+03d}"
    return "-" * sign + text


def show(value, inside=False):
    work()
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float):
        return show_decimal(value)
    if isinstance(value, str):
        return f'"{value}"' if inside else value
    if isinstance(value, list):
        return "[" + ", ".join(show(item, True) for item in value) + "]"
    if isinstance(value, dict):
        return "{" + ", ".join(f"{show(key, True)}: {show(item, True)}" for key, item in value.items()) + "}"
    if isinstance(value, int):
        return str(value)
    fields = ", ".join(f"{name}: {show(item, True)}" for name, item in vars(value).items())
    return f"Point({fields})"


HELPERS = {name: globals()[name] for name in "Stop add sub mul div down mod total at put drop show work limited join".split()}


def run(program):
    global work_left
    work_left = MOST_WORK
    lines = []
    names = {**HELPERS, "out": lambda *values: lines.append(" ".join(map(show, values)))}
    reason = ""
    try:
        exec(program, names)
    except Stop as stop:
        reason = str(stop)
    return ["\n".join([*lines, ""]), reason]


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf8")
    sys.stdout.reconfigure(encoding="utf8")
    json.dump([run(program) for program in json.load(sys.stdin)], sys.stdout)
