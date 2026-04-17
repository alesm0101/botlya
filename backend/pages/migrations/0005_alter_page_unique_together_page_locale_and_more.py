import uuid
from django.db import migrations, models


def generate_unique_uuids(apps, schema_editor):
    Page = apps.get_model('pages', 'Page')
    for page in Page.objects.all():
        page.translation_group = uuid.uuid4()
        page.save(update_fields=['translation_group'])


class Migration(migrations.Migration):

    dependencies = [
        ('pages', '0004_remove_page_active_page_status'),
        ('tenants', '0002_workspace_default_locale_workspace_supported_locales'),
    ]

    operations = [
        migrations.AlterUniqueTogether(
            name='page',
            unique_together=set(),
        ),
        migrations.AddField(
            model_name='page',
            name='locale',
            field=models.CharField(default='es', max_length=10),
        ),
        migrations.AddField(
            model_name='page',
            name='translation_group',
            field=models.UUIDField(default=uuid.uuid4),
        ),
        migrations.RunPython(generate_unique_uuids, migrations.RunPython.noop),
        migrations.AlterUniqueTogether(
            name='page',
            unique_together={('workspace', 'locale', 'translation_group'), ('workspace', 'parent', 'slug', 'locale')},
        ),
    ]
