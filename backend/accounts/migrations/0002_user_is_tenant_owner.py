from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="is_tenant_owner",
            field=models.BooleanField(
                default=False,
                help_text=(
                    "Cross-workspace authority within the tenant: create/delete workspaces, "
                    "billing, invite users to the tenant. Per-workspace content roles live in "
                    "WorkspaceMembership."
                ),
            ),
        ),
    ]
