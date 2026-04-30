from django.db import migrations, models


def backfill_orders(apps, schema_editor):
    """Assign sequential order values per workspace, preserving the
    pre-migration visible order (Meta.ordering was created_at)."""
    ServiceCategory = apps.get_model("services", "ServiceCategory")
    workspace_ids = (
        ServiceCategory.objects.values_list("workspace_id", flat=True).distinct()
    )
    for ws_id in workspace_ids:
        rows = ServiceCategory.objects.filter(workspace_id=ws_id).order_by("created_at")
        for index, row in enumerate(rows):
            row.order = index
            row.save(update_fields=["order"])


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("services", "0004_service_deleted_at_servicetranslation_deleted_at"),
    ]

    operations = [
        migrations.AlterModelOptions(
            name="servicecategory",
            options={
                "ordering": ["order", "created_at"],
                "verbose_name_plural": "service categories",
            },
        ),
        migrations.AddField(
            model_name="servicecategory",
            name="order",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.RunPython(backfill_orders, reverse_noop),
    ]
