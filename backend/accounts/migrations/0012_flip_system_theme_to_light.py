"""Flip existing `theme='system'` rows to `'light'`.

`system` was the original default since 0010_user_theme. We're moving
to `light` as the default — see 0011_alter_user_theme. Any user who
still has `theme='system'` never opted in explicitly; they inherited
the old default. Per the product decision, light is the canonical
default; dark / system are intentional opt-ins from /settings.

This is a one-time flip. Users who actually preferred `system` and had
clicked it in /settings would re-pick it after this runs; in practice
the project has very few users so far and none has been observed
intentionally setting `system`.
"""

from django.db import migrations


def flip_system_to_light(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    User.objects.filter(theme="system").update(theme="light")


def reverse_noop(apps, schema_editor):
    # Reverse is intentionally a no-op: we don't know which of the
    # `light` rows used to be `system` vs were explicitly chosen as
    # `light`. Reversing would over-restore.
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0011_alter_user_theme"),
    ]

    operations = [
        migrations.RunPython(flip_system_to_light, reverse_noop),
    ]
