"""Shared helpers for the translation stale-propagation signals.

`disable_stale_signal()` is an opt-out used by data migrations, management
commands, and any flow that creates/updates translations as a side effect
of bulk work, so that a source-locale save inside the block does not
propagate stale to siblings.
"""
from contextlib import contextmanager
from contextvars import ContextVar

_disabled: ContextVar[bool] = ContextVar("stale_signal_disabled", default=False)


def is_disabled() -> bool:
    return _disabled.get()


@contextmanager
def disable_stale_signal():
    token = _disabled.set(True)
    try:
        yield
    finally:
        _disabled.reset(token)
