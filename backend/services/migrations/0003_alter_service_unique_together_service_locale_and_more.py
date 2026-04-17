import uuid
from django.db import migrations, models


def generate_unique_uuids(apps, schema_editor):
    Service = apps.get_model('services', 'Service')
    for service in Service.objects.all():
        service.translation_group = uuid.uuid4()
        service.save(update_fields=['translation_group'])


class Migration(migrations.Migration):

    dependencies = [
        ('services', '0002_serviceblock'),
        ('tenants', '0002_workspace_default_locale_workspace_supported_locales'),
    ]

    operations = [
        migrations.AlterUniqueTogether(
            name='service',
            unique_together=set(),
        ),
        migrations.AddField(
            model_name='service',
            name='locale',
            field=models.CharField(default='es', max_length=10),
        ),
        migrations.AddField(
            model_name='service',
            name='translation_group',
            field=models.UUIDField(default=uuid.uuid4),
        ),
        migrations.RunPython(generate_unique_uuids, migrations.RunPython.noop),
        migrations.AlterUniqueTogether(
            name='service',
            unique_together={('workspace', 'locale', 'translation_group'), ('workspace', 'slug', 'locale')},
        ),
    ]
