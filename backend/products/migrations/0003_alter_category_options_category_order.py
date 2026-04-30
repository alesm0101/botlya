from django.db import migrations, models


def backfill_orders(apps, schema_editor):
    """Assign sequential order values per workspace, preserving the
    pre-migration visible order (Meta.ordering was created_at)."""
    Category = apps.get_model("products", "Category")
    workspace_ids = Category.objects.values_list("workspace_id", flat=True).distinct()
    for ws_id in workspace_ids:
        rows = Category.objects.filter(workspace_id=ws_id).order_by("created_at")
        for index, row in enumerate(rows):
            row.order = index
            row.save(update_fields=["order"])


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("products", "0002_alter_categorytranslation_slug_and_more"),
    ]

    operations = [
        migrations.AlterModelOptions(
            name="category",
            options={
                "ordering": ["order", "created_at"],
                "verbose_name_plural": "categories",
            },
        ),
        migrations.AddField(
            model_name="category",
            name="order",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.RunPython(backfill_orders, reverse_noop),
    ]
