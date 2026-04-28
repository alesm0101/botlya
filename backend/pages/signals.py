from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from core.translation_signals import is_disabled

from .models import PageTranslation

STALE_TEXT_FIELDS = (
    "title",
    "subtitle",
    "description",
    "short_description",
    "meta_title",
    "meta_description",
)


@receiver(pre_save, sender=PageTranslation)
def _capture_text_diff(sender, instance, **kwargs):
    instance._stale_text_diff = False
    if instance.pk is None:
        return
    try:
        prev = PageTranslation.all_objects.get(pk=instance.pk)
    except PageTranslation.DoesNotExist:
        return
    instance._stale_text_diff = any(
        getattr(prev, f) != getattr(instance, f) for f in STALE_TEXT_FIELDS
    )


@receiver(post_save, sender=PageTranslation)
def _propagate_stale_to_siblings(sender, instance, created, **kwargs):
    if created or is_disabled():
        return
    if not getattr(instance, "_stale_text_diff", False):
        return
    default_locale = instance.workspace.default_locale
    if instance.locale != default_locale:
        return
    PageTranslation.objects.filter(
        page_id=instance.page_id,
        translation_status="published",
    ).exclude(locale=default_locale).update(translation_status="stale")
