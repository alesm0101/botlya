from django.db import migrations, models


def backfill_orders(apps, schema_editor):
    """Assign sequential order values per workspace, preserving the
    pre-migration visible order (Meta.ordering was created_at)."""
    Service = apps.get_model("services", "Service")
    workspace_ids = Service.objects.values_list("workspace_id", flat=True).distinct()
    for ws_id in workspace_ids:
        rows = Service.objects.filter(workspace_id=ws_id).order_by("created_at")
        for index, row in enumerate(rows):
            row.order = index
            row.save(update_fields=["order"])


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("services", "0005_alter_servicecategory_options_servicecategory_order"),
    ]

    operations = [
        migrations.AlterModelOptions(
            name="service",
            options={
                "ordering": [
                    "category__order",
                    "category__created_at",
                    "-is_featured",
                    "order",
                    "created_at",
                ],
            },
        ),
        migrations.AddField(
            model_name="service",
            name="is_featured",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="service",
            name="order",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.RunPython(backfill_orders, reverse_noop),
    ]
