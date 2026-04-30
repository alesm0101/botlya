import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0004_remove_user_role"),
        ("tenants", "0002_workspacemembership"),
    ]

    operations = [
        migrations.RenameField(
            model_name="user",
            old_name="workspace",
            new_name="active_workspace",
        ),
        migrations.AlterField(
            model_name="user",
            name="active_workspace",
            field=models.ForeignKey(
                blank=True,
                help_text=(
                    "Currently active workspace for this user (UI session state — what "
                    "they see when they log in). Permissions live in WorkspaceMembership."
                ),
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="active_users",
                to="tenants.workspace",
            ),
        ),
    ]
