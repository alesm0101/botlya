from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import Tenant, Workspace


@receiver(post_save, sender=Tenant)
def create_default_workspace(sender, instance, created, **kwargs):
    if created:
        Workspace.objects.create(tenant=instance, name="Default", supported_locales=["es"])
